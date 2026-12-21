import { redirect } from "next/navigation";
import { requireUser } from "@/domain/auth/session";
import { prisma } from "@/lib/prisma";
import { partnerSalesSettings } from "./settings";

type PartnerSalesMembership = Awaited<ReturnType<typeof membershipsForUser>>[number];

async function membershipsForUser(userId: string) {
  return prisma.partnership.findMany({
    where: { userId },
    select: {
      id: true,
      partnerNumber: true,
      status: true,
      suspendedAt: true,
      terminatedAt: true,
      agreement: {
        select: {
          status: true,
          expiresAt: true,
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });
}

function isActiveAuthorizedPartnership(
  partnership: PartnerSalesMembership,
  now: Date,
) {
  return Boolean(
    partnership.status === "APPROVED" &&
      !partnership.suspendedAt &&
      !partnership.terminatedAt &&
      partnership.agreement?.status === "ACTIVE" &&
      (!partnership.agreement.expiresAt || partnership.agreement.expiresAt > now),
  );
}

export type PartnerSalesReadiness = {
  partnershipId: string | null;
  ready: boolean;
  channelEnabled: boolean;
  /** Plain-language reasons the sales tools are not yet available. */
  blockers: string[];
};

/**
 * Explains, for the partner dashboard, exactly what still stands between the
 * partner and their sales tools instead of silently redirecting them away.
 */
export async function partnerSalesReadiness(userId: string, now = new Date()): Promise<PartnerSalesReadiness> {
  const [settings, memberships] = await Promise.all([partnerSalesSettings(), membershipsForUser(userId)]);
  const active = memberships.find((membership) => isActiveAuthorizedPartnership(membership, now));
  const candidate = active ?? memberships.find((membership) => ["APPROVED", "CONDITIONALLY_APPROVED"].includes(membership.status));
  const blockers: string[] = [];
  if (!settings.enabled) blockers.push("The partner sales channel is not switched on yet. Innozanzi will notify you when it opens.");
  if (!candidate) blockers.push("You do not have an approved partnership.");
  else if (!active) {
    if (candidate.status === "CONDITIONALLY_APPROVED") blockers.push("Your partnership is conditionally approved. Complete the outstanding conditions with your account manager.");
    if (candidate.suspendedAt) blockers.push("Your partnership is suspended. Contact your account manager.");
    if (!candidate.agreement) blockers.push("Your partnership agreement has not been issued yet.");
    else if (candidate.agreement.status === "AWAITING_PARTNER_SIGNATURE") blockers.push("Sign your partnership agreement to unlock your sales tools.");
    else if (candidate.agreement.status !== "ACTIVE") blockers.push("Your partnership agreement is awaiting Innozanzi's countersignature.");
    else if (candidate.agreement.expiresAt && candidate.agreement.expiresAt <= now) blockers.push("Your partnership agreement has expired. Contact your account manager to renew it.");
  }
  return { partnershipId: active?.id ?? candidate?.id ?? null, ready: Boolean(settings.enabled && active), channelEnabled: settings.enabled, blockers };
}

export async function requirePartnerSalesContext(requestedPartnershipId?: string) {
  const context = await requireUser();
  const settings = await partnerSalesSettings();
  const memberships = await membershipsForUser(context.user.id);
  if (!memberships.length) redirect("/account/partnership");
  if (!settings.enabled) redirect("/account/partner?notice=sales-unavailable");

  const now = new Date();
  // A user may hold historical (terminated/expired) partnerships alongside the
  // current one.
  // current one: resolve to the single active, authorised membership. Two
  // simultaneously active partnerships are ambiguous and need explicit selection.
  const activeMemberships = memberships.filter((membership) => isActiveAuthorizedPartnership(membership, now));
  const partnership = requestedPartnershipId
    ? memberships.find((membership) => membership.id === requestedPartnershipId)
    : activeMemberships.length === 1
      ? activeMemberships[0]
      : undefined;

  if (!partnership || !isActiveAuthorizedPartnership(partnership, now)) {
    redirect("/account/partner?notice=sales-unavailable");
  }

  return { context, partnership };
}
