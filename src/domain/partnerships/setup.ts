import { partnerSalesSettings } from "@/domain/partner-sales/settings";
import { prisma } from "@/lib/prisma";
import { buildPartnerSetup, type PartnerSetup } from "./setup-steps";

export { buildPartnerSetup, type PartnerSetup, type PartnerSetupStep } from "./setup-steps";

export async function partnerSetup(partnershipId: string, now = new Date()): Promise<PartnerSetup | null> {
  const [partnership, settings] = await Promise.all([
    prisma.partnership.findUnique({
      where: { id: partnershipId },
      select: {
        id: true,
        status: true,
        suspendedAt: true,
        terminatedAt: true,
        agreement: { select: { status: true, expiresAt: true } },
        salesProfile: {
          select: {
            id: true,
            status: true,
            publicSlug: true,
            displayName: true,
            publicCatalogueEnabled: true,
            logoDocumentId: true,
            contactName: true,
            contactEmail: true,
            contactPhone: true,
          },
        },
      },
    }),
    partnerSalesSettings(),
  ]);
  if (!partnership) return null;
  const activeProducts = partnership.salesProfile
    ? await prisma.partnerCatalogueAssignment.count({ where: { profileId: partnership.salesProfile.id, status: "ACTIVE" } })
    : 0;
  return buildPartnerSetup({
    partnershipId: partnership.id,
    status: partnership.status,
    suspendedAt: partnership.suspendedAt,
    terminatedAt: partnership.terminatedAt,
    agreement: partnership.agreement,
    salesProfile: partnership.salesProfile,
    activeProducts,
    channelEnabled: settings.enabled,
    now,
  });
}
