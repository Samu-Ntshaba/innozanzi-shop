"use server";
import { randomBytes } from "node:crypto";
import Decimal from "decimal.js";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requirePermission, requireUser } from "@/domain/auth/session";
import { enqueueEmail } from "@/integrations/email/outbox";
import { emailTemplates } from "@/integrations/email/templates";
import { offerNumber } from "./service";
import { quoteExpiry, quotationNumber } from "@/domain/quotations/lifecycle";
const STANDARD_OFFER_TERMS =
  "Prices include VAT. Stock is reserved once the resulting quotation is paid. Standard Innozanzi terms and warranty apply.";

export async function updatePartnerRequest(formData: FormData) {
  const ctx = await requirePermission("partnership.request.manage");
  const idValue = String(formData.get("id") ?? "");
  function back(state: string, message?: string): never {
    redirect(`/admin/partnerships/requests/${encodeURIComponent(idValue)}?status=${state}${message ? `&message=${encodeURIComponent(message)}` : ""}`);
  }
  const parsedUpdate = z
    .object({
      id: z.string().uuid(),
      status: z.enum(
        ["RECEIVED", "ASSIGNED", "SOURCING", "AWAITING_SUPPLIER", "RESPONSE_READY", "CHANGES_REQUESTED", "FULFILLED", "CANCELLED", "CLOSED"],
        { message: "Choose a valid status." },
      ),
      adminResponse: z.string().trim().max(3000).optional(),
      internalNote: z.string().trim().max(3000).optional(),
      assignedToId: z.string().uuid().optional().or(z.literal("")),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsedUpdate.success) back("error", parsedUpdate.error.issues[0]?.message ?? "Check the request details.");
  const { id, status, adminResponse, internalNote, assignedToId } = parsedUpdate.data;
  if (status === "CANCELLED" && !adminResponse) back("error", "Tell the partner why the request cannot be supplied.");
  const request = await prisma.partnerRequest.findUniqueOrThrow({
    where: { id },
    include: { partnership: { include: { owner: true } } },
  });
  await prisma.$transaction([
    prisma.partnerRequest.update({
      where: { id },
      // Quick actions (e.g. decline) post only some fields; leave the rest unchanged.
      data: {
        status,
        ...(formData.has("adminResponse") ? { adminResponse: adminResponse || null } : {}),
        ...(formData.has("internalNote") ? { internalNote: internalNote || null } : {}),
        ...(formData.has("assignedToId") ? { assignedToId: assignedToId || null } : {}),
      },
    }),
    prisma.partnerActivity.create({
      data: {
        requestId: id,
        actorId: ctx.user.id,
        action: status,
        publicNote: adminResponse || null,
        internalNote: internalNote || null,
      },
    }),
    prisma.auditLog.create({
      data: {
        actorId: ctx.user.id,
        action: "partner-request.update",
        entityType: "PartnerRequest",
        entityId: id,
        before: { status: request.status },
        after: { status, assignedToId },
      },
    }),
  ]);
  try {
    await enqueueEmail(
      emailTemplates.partnerRequestUpdate(request.partnership.owner.email, request.requestNumber, status, adminResponse),
      request.partnership.userId,
    );
  } catch (error) {
    console.error("Partner request updated; notification failed.", error);
  }
  revalidatePath(`/admin/partnerships/requests/${id}`);
  redirect(`/admin/partnerships/requests/${id}?status=${status === "CANCELLED" ? "declined" : "updated"}`);
}
export async function createPartnerOffer(formData: FormData) {
  const ctx = await requirePermission("partnership.pricing.manage");
  const requestIdValue = String(formData.get("requestId") ?? "");
  const back = (status: string, message?: string) =>
    redirect(`/admin/partnerships/requests/${encodeURIComponent(requestIdValue)}?status=${status}${message ? `&message=${encodeURIComponent(message)}` : ""}`);
  const parsedOffer = z
    .object({
      requestId: z.string().uuid(),
      productId: z.string().uuid({ message: "Select the product being offered." }),
      quantity: z.coerce.number({ message: "Enter a quantity." }).int("Quantity must be a whole number.").positive("Quantity must be at least 1."),
      unitPrice: z.coerce.number({ message: "Enter the unit price." }).positive("Enter a unit price above R0."),
      deliveryTotal: z.coerce.number().nonnegative("Delivery cannot be negative.").default(0),
      availability: z.string().trim().max(300).default("In stock"),
      leadTime: z.string().trim().max(300).default("2–5 working days"),
      deliveryEstimate: z.string().trim().max(300).default("Within 5 working days of payment"),
      commercialTerms: z.string().trim().min(10, "Commercial terms must be at least 10 characters.").max(3000).default(STANDARD_OFFER_TERMS),
      validUntil: z.coerce.date().default(() => new Date(Date.now() + 7 * 86_400_000)),
    })
    // Blank optional fields fall back to the defaults above.
    .safeParse(Object.fromEntries([...formData.entries()].filter(([, value]) => typeof value !== "string" || value.trim() !== "")));
  if (!parsedOffer.success) return back("error", parsedOffer.error.issues[0]?.message ?? "Check the offer details.");
  const data = parsedOffer.data;
  // An offer is valid until the end of the chosen day, and must be in the future.
  const validUntil = new Date(data.validUntil);
  validUntil.setHours(23, 59, 59, 999);
  if (validUntil.getTime() <= Date.now()) return back("error", "The offer expiry date must be in the future.");
  const request = await prisma.partnerRequest.findUniqueOrThrow({
    where: { id: data.requestId },
    include: { partnership: { include: { owner: true } } },
  });
  if (["CANCELLED", "CLOSED", "FULFILLED", "CONVERTED_TO_QUOTATION", "CONVERTED_TO_ORDER"].includes(request.status)) {
    return back("error", "This request is closed and cannot receive a new offer.");
  }
  const product = await prisma.product.findUniqueOrThrow({ where: { id: data.productId } });
  const unit = new Decimal(data.unitPrice);
  const gross = unit.mul(data.quantity).toDecimalPlaces(2);
  const vat = gross.mul(15).div(115).toDecimalPlaces(2);
  const delivery = new Decimal(data.deliveryTotal);
  const offer = await prisma.$transaction(async (tx) => {
    const created = await tx.partnerRequestOffer.create({
      data: {
        offerNumber: offerNumber(),
        requestId: request.id,
        status: "SENT",
        subtotal: gross.minus(vat),
        vatTotal: vat,
        deliveryTotal: delivery,
        grandTotal: gross.plus(delivery),
        availability: data.availability,
        leadTime: data.leadTime,
        deliveryEstimate: data.deliveryEstimate,
        commercialTerms: data.commercialTerms,
        validUntil,
        sentAt: new Date(),
        createdById: ctx.user.id,
        items: {
          create: {
            productId: product.id,
            productName: product.name,
            sku: product.sku,
            quantity: data.quantity,
            unitPrice: unit,
            vatTotal: vat,
            lineTotal: gross,
          },
        },
      },
    });
    // A new offer supersedes any earlier offer still awaiting a response, so the
    // partner can only ever accept the current terms.
    await tx.partnerRequestOffer.updateMany({
      where: { requestId: request.id, status: "SENT", id: { not: created.id } },
      data: { status: "WITHDRAWN" },
    });
    await tx.partnerRequest.update({ where: { id: request.id }, data: { status: "OFFER_SENT" } });
    await tx.partnerActivity.create({
      data: {
        requestId: request.id,
        actorId: ctx.user.id,
        action: "OFFER_SENT",
        publicNote: `Offer ${created.offerNumber} is ready for review.`,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: ctx.user.id,
        action: "partner-offer.send",
        entityType: "PartnerRequestOffer",
        entityId: created.id,
        after: { offerNumber: created.offerNumber, total: created.grandTotal.toString() },
      },
    });
    return created;
  });
  try {
    await enqueueEmail(
      emailTemplates.partnerRequestUpdate(
        request.partnership.owner.email,
        request.requestNumber,
        "OFFER_SENT",
        `Offer ${offer.offerNumber} is available until ${offer.validUntil.toLocaleDateString("en-ZA")}.`,
      ),
      request.partnership.userId,
    );
  } catch (error) {
    console.error("Partner offer sent; notification failed.", error);
  }
  revalidatePath(`/admin/partnerships/requests/${request.id}`);
  back("offer");
}
export async function respondToPartnerOffer(formData: FormData) {
  const ctx = await requireUser();
  const { id, decision, response } = z
    .object({
      id: z.string().uuid(),
      decision: z.enum(["ACCEPTED", "DECLINED", "CHANGES_REQUESTED"]),
      response: z.string().trim().max(2000).optional(),
    })
    .parse(Object.fromEntries(formData));
  const offer = await prisma.partnerRequestOffer.findFirst({
    where: { id, request: { partnership: { userId: ctx.user.id } } },
    include: { items: true, request: { include: { partnership: { include: { owner: true } } } } },
  });
  if (!offer) redirect("/account/partner/requests");
  const back = (message: string) => redirect(`/account/partner/requests/${offer.requestId}?status=error&message=${encodeURIComponent(message)}`);
  if (offer.status !== "SENT") return back("This offer is no longer open. It may have been replaced by a newer offer.");
  if (offer.validUntil < new Date()) {
    await prisma.partnerRequestOffer.updateMany({ where: { id: offer.id, status: "SENT" }, data: { status: "EXPIRED" } });
    return back("This offer has expired. Request an amendment and Innozanzi will send updated terms.");
  }
  if (decision !== "ACCEPTED") {
    await prisma.$transaction([
      prisma.partnerRequestOffer.update({
        where: { id },
        data: {
          // A requested amendment closes this offer; Innozanzi replies with a new one.
          status: decision === "DECLINED" ? "DECLINED" : "WITHDRAWN",
          customerResponse: response || decision,
          respondedAt: new Date(),
        },
      }),
      prisma.partnerRequest.update({ where: { id: offer.requestId }, data: { status: decision } }),
      prisma.partnerActivity.create({
        data: { requestId: offer.requestId, actorId: ctx.user.id, action: decision, publicNote: response || null },
      }),
    ]);
    redirect(`/account/partner/requests/${offer.requestId}?status=${decision === "DECLINED" ? "declined" : "amendment"}`);
  }
  const expiry = quoteExpiry();
  await prisma.$transaction(async (tx) => {
    const qr = await tx.quotationRequest.create({
      data: {
        requestNumber: `QR-${Date.now().toString(36).toUpperCase()}-${randomBytes(3).toString("hex").toUpperCase()}`,
        userId: ctx.user.id,
        status: "IN_REVIEW",
        contactName: ctx.user.name ?? ctx.user.email,
        email: ctx.user.email,
        requirements: `Accepted partner offer ${offer.offerNumber}: ${offer.request.description}`,
        items: {
          create: offer.items.map((i) => ({
            productId: i.productId,
            productName: i.productName,
            requestedQuantity: i.quantity,
          })),
        },
      },
    });
    const quote = await tx.quotation.create({
      data: {
        quotationNumber: quotationNumber(),
        quotationRequestId: qr.id,
        customerId: ctx.user.id,
        status: "PROVISIONAL_GENERATED",
        kind: "PROVISIONAL",
        version: 1,
        subtotal: offer.subtotal,
        vatTotal: offer.vatTotal,
        deliveryTotal: offer.deliveryTotal,
        grandTotal: offer.grandTotal,
        validUntil: expiry,
        terms: offer.commercialTerms,
        notes: `Converted from accepted partner offer ${offer.offerNumber}`,
        items: {
          create: offer.items.map((i) => ({
            productId: i.productId,
            productName: i.productName,
            sku: i.sku,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
            vatRate: new Decimal("0.15"),
            vatTotal: i.vatTotal,
            lineTotal: i.lineTotal,
          })),
        },
      },
    });
    await tx.partnerRequestOffer.update({
      where: { id },
      data: { status: "ACCEPTED", customerResponse: response || null, respondedAt: new Date() },
    });
    await tx.partnerRequest.update({
      where: { id: offer.requestId },
      data: { status: "CONVERTED_TO_QUOTATION", linkedQuotationId: quote.id },
    });
    await tx.partnerActivity.create({
      data: {
        requestId: offer.requestId,
        actorId: ctx.user.id,
        action: "CONVERTED_TO_QUOTATION",
        publicNote: `Accepted offer converted to quotation ${quote.quotationNumber}.`,
      },
    });
    return quote;
  });
  redirect(`/account/quotations?partnerOffer=accepted`);
}
