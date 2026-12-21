import { NextResponse } from "next/server";
import { z } from "zod";
import { requirePartnerSalesContext } from "@/domain/partner-sales/access";
import { activateShowcase, PartnerEnquiryError, revokeShowcase } from "@/domain/partner-sales/showcases";
import { boundedFormData, browserMutationGuard } from "@/lib/security/request";
import { publicSiteUrl } from "@/lib/public-site-url";

export const runtime = "nodejs";

function target(status: string, message?: string) {
  const url = new URL("/account/partner/showcases", publicSiteUrl());
  url.searchParams.set("status", status);
  if (message) url.searchParams.set("message", message.slice(0, 180));
  return url;
}

/** Publish (activate) or revoke one of the signed-in partner's own showcases. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const guard = browserMutationGuard(request, "application/x-www-form-urlencoded");
  if (guard) return guard;
  const { partnership, context } = await requirePartnerSalesContext();
  let destination = target("error");
  try {
    const showcaseId = z.string().uuid().parse((await params).id);
    const formData = await boundedFormData(request, 4_096);
    const action = z.enum(["activate", "revoke"]).parse(formData.get("action"));
    const actor = { user: { id: context.user.id }, partnershipId: partnership.id };
    if (action === "activate") {
      await activateShowcase(showcaseId, actor);
      destination = target("published");
    } else {
      await revokeShowcase(showcaseId, actor, "Partner revoked the showcase link.");
      destination = target("revoked");
    }
  } catch (error) {
    destination = target(
      "error",
      error instanceof PartnerEnquiryError ? error.message : "That showcase action could not be completed.",
    );
  }
  return NextResponse.redirect(destination, 303);
}
