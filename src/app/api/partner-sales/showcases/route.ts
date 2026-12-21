import { NextResponse } from "next/server";
import { z } from "zod";
import { requirePartnerSalesContext } from "@/domain/partner-sales/access";
import { activateShowcase, createShowcase, PartnerEnquiryError } from "@/domain/partner-sales/showcases";
import { boundedFormData, browserMutationGuard } from "@/lib/security/request";
import { publicSiteUrl } from "@/lib/public-site-url";

export const runtime = "nodejs";

function target(path: string, status: string, message?: string) {
  const url = new URL(path, publicSiteUrl());
  url.searchParams.set("status", status);
  if (message) url.searchParams.set("message", message.slice(0, 180));
  return url;
}

function text(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

/** Safe, specific feedback: domain and validation messages never contain private data. */
function showcaseErrorMessage(error: unknown) {
  if (error instanceof PartnerEnquiryError) return error.message;
  if (error instanceof z.ZodError) {
    const issue = error.issues[0];
    if (issue?.path.includes("assignmentIds")) return "Select at least one approved catalogue item.";
    if (issue?.path.includes("title")) return "Enter a showcase title (plain text, up to 180 characters).";
    if (issue?.path.includes("introduction")) return "The introduction must be plain text up to 1,200 characters.";
    return issue?.message ?? "Please check the showcase details.";
  }
  return "The showcase could not be saved. Please try again.";
}

export async function POST(request: Request) {
  const guard = browserMutationGuard(request, "application/x-www-form-urlencoded");
  if (guard) return guard;

  let destination = target("/account/partner/showcases/new", "error");
  try {
    const formData = await boundedFormData(request, 32_768);
    const partnershipId = z.string().uuid().parse(text(formData, "partnershipId"));
    const profileId = z.string().uuid().parse(text(formData, "profileId"));
    const { context } = await requirePartnerSalesContext(partnershipId);
    const assignmentIds = formData
      .getAll("assignmentIds")
      .filter((value): value is string => typeof value === "string")
      .map((value) => z.string().uuid().parse(value));
    const actor = { user: { id: context.user.id }, partnershipId };
    const result = await createShowcase(
      {
        partnershipId,
        profileId,
        title: text(formData, "title"),
        introduction: text(formData, "introduction"),
        visibility: "PUBLIC",
        assignmentIds,
      },
      actor,
    );
    const publish = formData.get("publish") === "on";
    if (publish) await activateShowcase(result.showcaseId, actor);
    destination = target("/account/partner/showcases", publish ? "published" : "created");
    destination.searchParams.set("showcase", result.publicId);
  } catch (error) {
    // Next.js redirects (e.g. an unauthorised partner) must propagate.
    if (error && typeof error === "object" && "digest" in error) throw error;
    destination = target("/account/partner/showcases/new", "error", showcaseErrorMessage(error));
  }
  return NextResponse.redirect(destination, 303);
}
