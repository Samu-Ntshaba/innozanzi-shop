"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/domain/auth/session";

/** Optional form fields arrive as "" — treat them as not supplied. */
function filled(formData: FormData) {
  return Object.fromEntries([...formData.entries()].filter(([, value]) => typeof value !== "string" || value.trim() !== ""));
}

function back(partnershipId: string, status: string, message?: string): never {
  redirect(`/admin/partnerships/partners/${encodeURIComponent(partnershipId)}?status=${status}${message ? `&message=${encodeURIComponent(message)}` : ""}`);
}

export async function addPartnerCommercialTerm(formData: FormData) {
  const ctx = await requirePermission("partnership.pricing.manage");
  const partnershipId = String(formData.get("partnershipId") ?? "");
  const parsed = z
    .object({
      partnershipId: z.string().uuid(),
      type: z.enum(["STANDARD_DISCOUNT", "CATEGORY_DISCOUNT", "PRODUCT_PRICE", "QUANTITY_PRICE", "PAYMENT_TERMS", "DELIVERY_TERMS", "SINGLE_ITEM_PERMISSION", "OTHER"], { message: "Choose a term type." }),
      title: z.string().trim().min(3, "Give the term a title of at least 3 characters.").max(160),
      value: z.string().trim().min(1, "Describe the term.").max(1000),
      minimumQty: z.coerce.number().int().positive("Minimum quantity must be at least 1.").optional(),
      validUntil: z.coerce.date().optional(),
    })
    .safeParse(filled(formData));
  if (!parsed.success) back(partnershipId, "error", parsed.error.issues[0]?.message);
  const data = parsed.data;
  const term = await prisma.partnerCommercialTerm.create({ data: { ...data, createdById: ctx.user.id } });
  await prisma.auditLog.create({
    data: {
      actorId: ctx.user.id,
      action: "partnership.commercial-term.create",
      entityType: "PartnerCommercialTerm",
      entityId: term.id,
      after: { partnershipId: data.partnershipId, type: data.type, title: data.title, value: data.value },
    },
  });
  revalidatePath(`/admin/partnerships/partners/${data.partnershipId}`);
  back(data.partnershipId, "term");
}

export async function addPartnerBenefit(formData: FormData) {
  const ctx = await requirePermission("partnership.partner.manage");
  const partnershipId = String(formData.get("partnershipId") ?? "");
  const parsed = z
    .object({
      partnershipId: z.string().uuid(),
      name: z.string().trim().min(3, "Give the benefit a name of at least 3 characters.").max(160),
      description: z.string().trim().min(5, "Describe the benefit.").max(1000),
    })
    .safeParse(filled(formData));
  if (!parsed.success) back(partnershipId, "error", parsed.error.issues[0]?.message);
  const data = parsed.data;
  const benefit = await prisma.partnerBenefit.create({ data });
  await prisma.auditLog.create({
    data: {
      actorId: ctx.user.id,
      action: "partnership.benefit.create",
      entityType: "PartnerBenefit",
      entityId: benefit.id,
      after: { partnershipId: data.partnershipId, name: data.name },
    },
  });
  revalidatePath(`/admin/partnerships/partners/${data.partnershipId}`);
  back(data.partnershipId, "benefit");
}
