import { notFound } from "next/navigation";
import { AdminPage, Panel, StatusBadge, tableClass } from "@/components/admin/admin-ui";
import { PartnerPackageForm } from "@/components/admin/partner-package-form";
import { FlashNotice } from "@/components/ui/flash-notice";
import { requirePermission } from "@/domain/auth/session";
import { PACKAGE_TIER_LABELS } from "@/domain/partner-packages/pricing";
import { packageProductOptions } from "@/domain/partner-packages/product-options";
import { getPricedPackage } from "@/domain/partner-packages/service";
import { formatZar } from "@/lib/money";

export default async function EditPartnerPackage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ status?: string; message?: string }>;
}) {
  await requirePermission("partnership.pricing.manage");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const [priced, products] = await Promise.all([getPricedPackage(id), packageProductOptions()]);
  if (!priced) notFound();
  const { pkg, price, unavailableItems } = priced;

  return (
    <AdminPage
      title={pkg.name}
      description={`${PACKAGE_TIER_LABELS[pkg.tier]} partners · ${pkg._count.orders} order(s)`}
      actions={<StatusBadge value={pkg.status === "ACTIVE" ? "LIVE" : pkg.status} />}
    >
      <FlashNotice message={query.message} status={query.status} successes={{ saved: "Package saved." }} />
      <div className="grid gap-4 xl:grid-cols-[1.2fr_.8fr]">
        <Panel title="Package">
          <PartnerPackageForm
            products={products}
            values={{
              id: pkg.id,
              name: pkg.name,
              description: pkg.description,
              tier: pkg.tier,
              status: pkg.status,
              partnerMarginPercent: pkg.partnerMarginPercent.toString(),
              extraMarginPercent: pkg.extraMarginPercent.toString(),
              sellingPriceOverride: pkg.sellingPriceOverride?.toString() ?? null,
              sortOrder: pkg.sortOrder,
              items: pkg.items.map((item) => ({ productId: item.productId, quantity: item.quantity })),
            }}
          />
        </Panel>
        <Panel title="Price breakdown" description="Based on today's cost prices. It updates automatically when costs change.">
          {price.ok ? (
            <>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div className="border border-slate-200 p-3">
                  <dt className="text-xs text-slate-500">Partner pays us</dt>
                  <dd className="text-lg font-semibold">{formatZar(price.partnerTotal.toString())}</dd>
                </div>
                <div className="border border-slate-200 p-3">
                  <dt className="text-xs text-slate-500">Partner must sell at</dt>
                  <dd className="text-lg font-semibold">{formatZar(price.sellingPrice.toString())}</dd>
                </div>
                <div className="border border-slate-200 p-3">
                  <dt className="text-xs text-slate-500">Partner profit</dt>
                  <dd className="font-semibold">
                    {formatZar(price.partnerProfit.toString())} ({price.partnerProfitPercent.toString()}%)
                  </dd>
                </div>
                <div className="border border-slate-200 p-3">
                  <dt className="text-xs text-slate-500">Our profit (after fees)</dt>
                  <dd className="font-semibold">{formatZar(price.innozanziProfit.toString())}</dd>
                </div>
              </dl>
              <p className="mt-3 text-xs text-slate-500">
                Supplier cost {formatZar(price.costTotal.toString())} · same items in our shop {formatZar(price.retailTotal.toString())}
.
              </p>
              {price.aboveRetail ? (
                <p className="mt-2 rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
                  The partner&apos;s selling price is {formatZar(price.sellingPrice.minus(price.retailTotal).toString())} above our own shop price for the same items. Lower the partner profit or set a fixed selling price if that matters.
                </p>
              ) : null}
              <table className={`${tableClass} mt-3`}>
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Qty</th>
                    <th>Partner pays (each)</th>
                  </tr>
                </thead>
                <tbody>
                  {price.lines.map((line) => (
                    <tr key={line.productId}>
                      <td>{line.name}</td>
                      <td>{line.quantity}</td>
                      <td>{formatZar(line.partnerUnit.toString())}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : (
            <p className="text-sm text-rose-700">{price.reason}</p>
          )}
          {unavailableItems.length ? <p className="mt-3 text-sm text-amber-700">Out of stock now: {unavailableItems.join(", ")}.</p> : null}
        </Panel>
      </div>
    </AdminPage>
  );
}
