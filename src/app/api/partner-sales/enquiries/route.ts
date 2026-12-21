import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { CATALOGUE_ENQUIRY_PREFIX, createPartnerEnquiry, PartnerEnquiryError } from "@/domain/partner-sales/enquiries";
import { enquiryItems } from "@/domain/partner-sales/enquiry-form";
import { boundedFormData, browserMutationGuard, clientAddress } from "@/lib/security/request";
import { publicSiteUrl } from "@/lib/public-site-url";

export const runtime = "nodejs";

function redirectTarget(partnerSlug: string, publicId: string | null) {
  const path = publicId
    ? `/p/${encodeURIComponent(partnerSlug)}/s/${encodeURIComponent(publicId)}`
    : `/p/${encodeURIComponent(partnerSlug)}`;
  const target = new URL(path, publicSiteUrl());
  target.hash = "request-quotation";
  return target;
}

function stringField(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function friendlyError(error: unknown) {
  if (error instanceof PartnerEnquiryError) return error.message;
  if (error instanceof z.ZodError) {
    const issue = error.issues[0];
    const field = String(issue?.path[0] ?? "");
    const labels: Record<string, string> = {
      companyName: "Enter your company name.",
      contactName: "Enter a contact name.",
      email: "Enter a valid email address.",
      destination: "Enter the delivery destination.",
      timing: "Tell us when you need the order.",
      items: "Choose a quantity for at least one item.",
      consent: "Please confirm consent so the partner team can respond.",
    };
    return labels[field] ?? issue?.message ?? "Please check the enquiry fields and try again.";
  }
  return "The enquiry could not be submitted. Please try again shortly.";
}

export async function POST(request: Request) {
  const guard = browserMutationGuard(request, "application/x-www-form-urlencoded");
  if (guard) return guard;

  let target = new URL("/", publicSiteUrl());
  try {
    const formData = await boundedFormData(request, 32_768);
    const partnerSlug = z
      .string()
      .trim()
      .min(3)
      .max(100)
      .regex(/^[a-z0-9-]+$/)
      .parse(formData.get("partnerSlug"));
    const showcaseId = stringField(formData, "publicId").trim() || null;
    if (showcaseId) z.string().min(3).max(100).parse(showcaseId);
    target = redirectTarget(partnerSlug, showcaseId);
    // A private showcase needs its token to reopen after the redirect.
    const accessToken = stringField(formData, "accessToken");
    if (showcaseId && accessToken) target.searchParams.set("accessToken", accessToken.slice(0, 512));
    const publicId = showcaseId ?? `${CATALOGUE_ENQUIRY_PREFIX}${partnerSlug}`;
    const items = enquiryItems(formData);
    const idempotencyKey =
      stringField(formData, "idempotencyKey") ||
      createHash("sha256")
        .update(
          JSON.stringify({
            publicId,
            companyName: stringField(formData, "companyName"),
            contactName: stringField(formData, "contactName"),
            email: stringField(formData, "email").toLowerCase(),
            items,
          }),
        )
        .digest("hex");
    await createPartnerEnquiry({
      publicId,
      accessToken: stringField(formData, "accessToken") || undefined,
      companyName: stringField(formData, "companyName"),
      contactName: stringField(formData, "contactName"),
      email: stringField(formData, "email"),
      phone: stringField(formData, "phone") || undefined,
      items,
      destination: stringField(formData, "destination"),
      timing: stringField(formData, "timing"),
      deliveryInstructions: stringField(formData, "deliveryInstructions"),
      consent: (formData.get("consent") === "on" || formData.get("consent") === "true") as true,
      idempotencyKey,
      rateLimitKey: clientAddress(request.headers),
    });
    target.searchParams.set("submitted", "1");
  } catch (error) {
    target.searchParams.set("status", "error");
    target.searchParams.set("message", friendlyError(error).slice(0, 200));
  }
  return NextResponse.redirect(target, 303);
}
