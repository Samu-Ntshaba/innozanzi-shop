import { prisma } from "@/lib/prisma";
import { buildPartnerSetup, type PartnerSetup } from "./setup-steps";

export { buildPartnerSetup, type PartnerSetup, type PartnerSetupStep } from "./setup-steps";

export async function partnerSetup(partnershipId: string, now = new Date()): Promise<PartnerSetup | null> {
  const partnership = await prisma.partnership.findUnique({
    where: { id: partnershipId },
    select: {
      id: true,
      status: true,
      suspendedAt: true,
      terminatedAt: true,
      packageTier: true,
      agreement: { select: { status: true, expiresAt: true } },
      salesProfile: { select: { status: true, publicSlug: true, publicCatalogueEnabled: true } },
    },
  });
  if (!partnership) return null;
  const packagesForTier = partnership.packageTier
    ? await prisma.partnerPackage.count({ where: { tier: partnership.packageTier, status: "ACTIVE" } })
    : 0;
  return buildPartnerSetup({ ...partnership, partnershipId: partnership.id, packagesForTier, now });
}
