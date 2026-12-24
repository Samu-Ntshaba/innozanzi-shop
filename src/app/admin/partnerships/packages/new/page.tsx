import { AdminPage, Panel } from "@/components/admin/admin-ui";
import { PartnerPackageForm } from "@/components/admin/partner-package-form";
import { FlashNotice } from "@/components/ui/flash-notice";
import { requirePermission } from "@/domain/auth/session";
import { DEFAULT_PARTNER_MARGIN, PACKAGE_TIERS, type PackageTier } from "@/domain/partner-packages/pricing";
import { packageProductOptions } from "@/domain/partner-packages/product-options";

export default async function NewPartnerPackage({ searchParams }: { searchParams: Promise<{ tier?: string; status?: string; message?: string }> }) {
  await requirePermission("partnership.pricing.manage");
  const query = await searchParams;
  const tier: PackageTier = PACKAGE_TIERS.includes(query.tier as PackageTier) ? (query.tier as PackageTier) : "SMALL";
  const products = await packageProductOptions();
  return (
    <AdminPage title="New package" description="Pick the products and the partner's profit. Prices are worked out for you.">
      <FlashNotice message={query.message} status={query.status} successes={{}} />
      <Panel>
        <PartnerPackageForm
          products={products}
          values={{
            name: "",
            description: null,
            tier,
            status: "DRAFT",
            partnerMarginPercent: String(DEFAULT_PARTNER_MARGIN[tier]),
            extraMarginPercent: "0",
            sellingPriceOverride: null,
            sortOrder: 0,
            items: [],
          }}
        />
      </Panel>
    </AdminPage>
  );
}
