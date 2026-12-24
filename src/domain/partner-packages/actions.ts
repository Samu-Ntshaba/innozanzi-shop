"use server";
import { randomBytes } from "node:crypto";
import Decimal from "decimal.js";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission, requireUser } from "@/domain/auth/session";
import { getCommerceSettings } from "@/domain/commerce/settings";
import { sendStaffEmail } from "@/domain/notifications/role-email";
import { quoteExpiry, quotationNumber } from "@/domain/quotations/lifecycle";
import { emailTemplates } from "@/integrations/email/templates";
import { prisma } from "@/lib/prisma";
import { PACKAGE_TIERS } from "./pricing";
import { getPricedPackage, partnerPackageAccess } from "./service";
import { createStarterPackages as buildStarterPackages } from "./starter";

const ADMIN_BASE = "/admin/partnerships/packages";
const MAX_ITEMS = 20;

function go(path: string, status: string, message?: string): never {
  const separator = path.includes("?") ? "&" : "?";
  redirect(`${path}${separator}status=${status}${message ? `&message=${encodeURIComponent(message.slice(0, 300))}` : ""}`);
}

const packageSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(3, "Give the package a name of at least 3 characters.").max(120),
  description: z.string().trim().max(1000).optional(),
  tier: z.enum(PACKAGE_TIERS, { message: "Choose who the package is for." }),
  status: z.enum(["ACTIVE", "DRAFT", "ARCHIVED"]),
  partnerMarginPercent: z.coerce.number({ message: "Enter the partner's profit %." }).min(0, "Partner profit cannot be negative.").max(100, "Partner profit must be 100% or less."),
  extraMarginPercent: z.coerce.number().min(0, "Extra margin cannot be negative.").max(50, "Extra margin must be 50% or less.").default(0),
  sellingPriceOverride: z.coerce.number().positive("A fixed selling price must be above R0.").optional(),
  sortOrder: z.coerce.number().int().min(0).max(10_000).default(0),
});

function packageItems(formData: FormData) {
  const items = new Map<string, number>();
  for (let index = 0; index < MAX_ITEMS; index += 1) {
    const productId = String(formData.get(`productId-${index}`) ?? "").trim();
    const quantityValue = String(formData.get(`quantity-${index}`) ?? "").trim();
    if (!productId) continue;
    const quantity = Number(quantityValue || "1");
    if (!z.string().uuid().safeParse(productId).success) throw new Error("Choose a valid product.");
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) throw new Error("Quantities must be whole numbers from 1 to 1,000.");
    items.set(productId, (items.get(productId) ?? 0) + quantity);
  }
  return items;
}

export async function savePartnerPackage(formData: FormData) {
  const ctx = await requirePermission("partnership.pricing.manage");
  const idValue = String(formData.get("id") ?? "");
  const back = idValue ? `${ADMIN_BASE}/${idValue}` : `${ADMIN_BASE}/new`;
  const parsed = packageSchema.safeParse(Object.fromEntries([...formData.entries()].filter(([, value]) => typeof value !== "string" || value.trim() !== "")));
  if (!parsed.success) go(back, "error", parsed.error.issues[0]?.message);
  let items: Map<string, number>;
  try {
    items = packageItems(formData);
  } catch (error) {
    go(back, "error", error instanceof Error ? error.message : "Check the products.");
  }
  const data = parsed.data;
  if (data.status === "ACTIVE" && items.size === 0) go(back, "error", "Add at least one product before making the package available.");
  const values = {
    name: data.name,
    description: data.description || null,
    tier: data.tier,
    status: data.status,
    partnerMarginPercent: data.partnerMarginPercent,
    extraMarginPercent: data.extraMarginPercent,
    sellingPriceOverride: data.sellingPriceOverride ?? null,
    sortOrder: data.sortOrder,
  };
  const saved = await prisma.$transaction(async (tx) => {
    const row = data.id
      ? await tx.partnerPackage.update({ where: { id: data.id }, data: values })
      : await tx.partnerPackage.create({ data: values });
    await tx.partnerPackageItem.deleteMany({ where: { packageId: row.id } });
    if (items.size) await tx.partnerPackageItem.createMany({ data: [...items].map(([productId, quantity]) => ({ packageId: row.id, productId, quantity })) });
    await tx.auditLog.create({
      data: {
        actorId: ctx.user.id,
        action: data.id ? "partner-package.update" : "partner-package.create",
        entityType: "PartnerPackage",
        entityId: row.id,
        after: { ...values, items: [...items].map(([productId, quantity]) => ({ productId, quantity })) },
      },
    });
    return row;
  });
  revalidatePath(ADMIN_BASE);
  go(`${ADMIN_BASE}/${saved.id}`, "saved");
}

export async function setPartnerPackageStatus(formData: FormData) {
  const ctx = await requirePermission("partnership.pricing.manage");
  const parsed = z.object({ id: z.string().uuid(), status: z.enum(["ACTIVE", "DRAFT", "ARCHIVED"]) }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) go(ADMIN_BASE, "error", "Choose a valid package.");
  const { id, status } = parsed.data;
  if (status === "ACTIVE" && !(await prisma.partnerPackageItem.count({ where: { packageId: id } }))) go(ADMIN_BASE, "error", "Add products to the package before making it available.");
  await prisma.partnerPackage.update({ where: { id }, data: { status } });
  await prisma.auditLog.create({ data: { actorId: ctx.user.id, action: "partner-package.status", entityType: "PartnerPackage", entityId: id, after: { status } } });
  revalidatePath(ADMIN_BASE);
  go(ADMIN_BASE, status === "ACTIVE" ? "published" : status === "ARCHIVED" ? "archived" : "hidden");
}

/** Deletes an unused package; one that partners have ordered is archived instead so order history stays intact. */
export async function deletePartnerPackage(formData: FormData) {
  const ctx = await requirePermission("partnership.pricing.manage");
  const id = z.string().uuid().safeParse(formData.get("id"));
  if (!id.success) go(ADMIN_BASE, "error", "Choose a valid package.");
  const orders = await prisma.partnerPackageOrder.count({ where: { packageId: id.data } });
  if (orders) {
    await prisma.partnerPackage.update({ where: { id: id.data }, data: { status: "ARCHIVED" } });
  } else {
    await prisma.partnerPackage.delete({ where: { id: id.data } });
  }
  await prisma.auditLog.create({ data: { actorId: ctx.user.id, action: orders ? "partner-package.archive" : "partner-package.delete", entityType: "PartnerPackage", entityId: id.data } });
  revalidatePath(ADMIN_BASE);
  go(ADMIN_BASE, orders ? "archived" : "deleted");
}

export async function createStarterPartnerPackages() {
  const ctx = await requirePermission("partnership.pricing.manage");
  const created = await buildStarterPackages();
  await prisma.auditLog.create({ data: { actorId: ctx.user.id, action: "partner-package.starter", entityType: "PartnerPackage", entityId: "starter", after: { created } } });
  revalidatePath(ADMIN_BASE);
  if (!created) go(ADMIN_BASE, "error", "No starter packages could be built: we need published, in-stock products with cost prices (laptops, printers, routers, monitors…). Create packages by hand instead.");
  go(ADMIN_BASE, "starter", String(created));
}

export async function setPartnerPackageTier(formData: FormData) {
  const ctx = await requirePermission("partnership.partner.manage");
  const parsed = z.object({ partnershipId: z.string().uuid(), tier: z.enum(PACKAGE_TIERS) }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) go("/admin/partnerships/partners", "error", "Choose small, medium or big.");
  const { partnershipId, tier } = parsed.data;
  await prisma.partnership.update({ where: { id: partnershipId }, data: { packageTier: tier } });
  await prisma.auditLog.create({ data: { actorId: ctx.user.id, action: "partnership.package-tier", entityType: "Partnership", entityId: partnershipId, after: { tier } } });
  revalidatePath(`/admin/partnerships/partners/${partnershipId}`);
  go(`/admin/partnerships/partners/${partnershipId}`, "tier");
}

/** Partner orders a package: creates an accepted final quotation at the partner price, ready to pay. */
export async function orderPartnerPackage(formData: FormData) {
  const ctx = await requireUser();
  const back = "/account/partner/packages";
  const parsed = z
    .object({
      packageId: z.string().uuid(),
      quantity: z.coerce.number().int("Order whole packages.").min(1, "Order at least one package.").max(50, "Order up to 50 packages at a time; contact us for more."),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) go(back, "error", parsed.error.issues[0]?.message);
  const { packageId, quantity } = parsed.data;
  const access = await partnerPackageAccess(ctx.user.id);
  if (access.state !== "OPEN") go(back, "error", "Your packages open once your agreement is signed and accepted.");
  const priced = await getPricedPackage(packageId);
  if (!priced || priced.pkg.status !== "ACTIVE" || priced.pkg.tier !== access.tier) go(back, "error", "This package is not available to you.");
  if (!priced.available) go(back, "error", `Some items are out of stock right now (${priced.unavailableItems.join(", ")}). Please try again later or contact us.`);
  const price = priced.price;
  if (!price.ok) go(back, "error", "This package cannot be priced right now. Please contact us.");

  const settings = await getCommerceSettings();
  const vatRate = settings.vatRegistered ? new Decimal(settings.vatPercent).div(100) : new Decimal(0);
  const lines = price.lines.map((line) => {
    const units = line.quantity * quantity;
    const lineTotal = line.partnerUnit.mul(units).toDecimalPlaces(2);
    const vat = vatRate.gt(0) ? lineTotal.mul(vatRate).div(vatRate.plus(1)).toDecimalPlaces(2) : new Decimal(0);
    return { ...line, units, lineTotal, vat };
  });
  const grandTotal = lines.reduce((sum, line) => sum.plus(line.lineTotal), new Decimal(0));
  const vatTotal = lines.reduce((sum, line) => sum.plus(line.vat), new Decimal(0));
  const now = new Date();
  const number = quotationNumber();
  const partnership = await prisma.partnership.findUniqueOrThrow({
    where: { id: access.partnershipId },
    select: { id: true, partnerNumber: true, sourceApplication: { select: { tradingName: true, registeredBusinessName: true, representativePhone: true } } },
  });
  const partnerName = partnership.sourceApplication.tradingName ?? partnership.sourceApplication.registeredBusinessName ?? ctx.user.name ?? ctx.user.email;

  await prisma.$transaction(async (tx) => {
    const request = await tx.quotationRequest.create({
      data: {
        requestNumber: `QR-${Date.now().toString(36).toUpperCase()}-${randomBytes(3).toString("hex").toUpperCase()}`,
        userId: ctx.user.id,
        status: "QUOTED",
        contactName: ctx.user.name ?? ctx.user.email,
        email: ctx.user.email,
        phone: partnership.sourceApplication.representativePhone ?? null,
        companyName: partnerName,
        requirements: `Partner package order: ${quantity} × ${priced.pkg.name}`,
        items: { create: lines.map((line) => ({ productId: line.productId, productName: line.name, requestedQuantity: line.units })) },
      },
    });
    const quote = await tx.quotation.create({
      data: {
        quotationNumber: number,
        quotationRequestId: request.id,
        customerId: ctx.user.id,
        status: "ACCEPTED",
        kind: "FINAL",
        version: 1,
        subtotal: grandTotal.minus(vatTotal),
        vatTotal,
        deliveryTotal: 0,
        grandTotal,
        validUntil: quoteExpiry(),
        issuedAt: now,
        finalApprovedAt: now,
        acceptedAt: now,
        acceptedVersion: 1,
        acceptedAmount: grandTotal,
        acceptedById: ctx.user.id,
        acceptanceMetadata: { source: "partner-package", packageId, quantity },
        terms: "Partner package price. Delivery included. Resell at the agreed selling price only, as set out in your partner agreement.",
        notes: `${quantity} × ${priced.pkg.name}. Agreed selling price per package: R ${price.sellingPrice.toFixed(2)}.`,
        items: {
          create: lines.map((line) => ({
            productId: line.productId,
            productName: line.name,
            sku: line.sku,
            quantity: line.units,
            unitPrice: line.partnerUnit,
            costPrice: line.cost,
            vatRate,
            vatTotal: line.vat,
            lineTotal: line.lineTotal,
            pricingRule: "PARTNER_PACKAGE",
            sourceSnapshot: { packageId, packageName: priced.pkg.name },
          })),
        },
      },
    });
    await tx.quotationVersion.create({
      data: {
        quotationId: quote.id,
        version: 1,
        kind: "FINAL",
        createdById: ctx.user.id,
        snapshot: {
          source: "partner-package",
          packageId,
          packageName: priced.pkg.name,
          quantity,
          sellingPrice: price.sellingPrice.toString(),
          items: lines.map((line) => ({ productId: line.productId, quantity: line.units, unitPrice: line.partnerUnit.toString(), lineTotal: line.lineTotal.toString() })),
          grandTotal: grandTotal.toString(),
          capturedAt: now.toISOString(),
        },
      },
    });
    await tx.partnerPackageOrder.create({
      data: {
        packageId,
        partnershipId: partnership.id,
        quotationId: quote.id,
        quantity,
        partnerTotal: grandTotal,
        sellingTotal: price.sellingPrice.mul(quantity),
      },
    });
    await tx.auditLog.create({
      data: { actorId: ctx.user.id, action: "partner-package.order", entityType: "Quotation", entityId: quote.id, after: { packageId, quantity, grandTotal: grandTotal.toString() } },
    });
  });
  try {
    await sendStaffEmail("PARTNERSHIP_APPLICATION", emailTemplates.partnerPackageOrderAlert(number, partnerName, `${quantity} × ${priced.pkg.name}`, grandTotal.toFixed(2)));
  } catch (error) {
    console.error("Package order saved; staff notification failed.", error);
  }
  redirect(`/account/quotations?partnerPackage=ordered`);
}
