import Link from "next/link";
import { AdminPage, EmptyState, StatusBadge, buttonClass, secondaryButtonClass } from "@/components/admin/admin-ui";
import { FlashNotice } from "@/components/ui/flash-notice";
import { requirePermission } from "@/domain/auth/session";
import { createStarterPartnerPackages, deletePartnerPackage, setPartnerPackageStatus } from "@/domain/partner-packages/actions";
import { PACKAGE_TIER_LABELS, PACKAGE_TIERS } from "@/domain/partner-packages/pricing";
import { listPricedPackages } from "@/domain/partner-packages/service";
import { formatZar } from "@/lib/money";

export default async function PartnerPackagesAdmin({ searchParams }: { searchParams: Promise<{ status?: string; message?: string; archived?: string }> }) {
  await requirePermission("partnership.pricing.manage");
  const query = await searchParams;
  const showArchived = query.archived === "1";
  const packages = await listPricedPackages({ statuses: showArchived ? ["ACTIVE", "DRAFT", "ARCHIVED"] : ["ACTIVE", "DRAFT"] });
  const starterMessage = query.status === "starter" ? `${query.message ?? "Starter"} starter packages created as drafts. Check the products and prices, then publish them.` : "";

  return (
    <AdminPage
      title="Partner packages"
      description="Bundles partners buy from us and resell at a fixed price. Partners only see live packages for their business size."
      actions={
        <>
          <Link className={secondaryButtonClass} href={showArchived ? "/admin/partnerships/packages" : "/admin/partnerships/packages?archived=1"}>
            {showArchived ? "Hide archived" : "Show archived"}
          </Link>
          <Link className={buttonClass} href="/admin/partnerships/packages/new">
            New package
          </Link>
        </>
      }
    >
      <FlashNotice
        message={query.status === "starter" ? undefined : query.message}
        status={query.status}
        successes={{
          starter: starterMessage,
          published: "Package is live. Partners of that size can now order it.",
          hidden: "Package hidden from partners.",
          archived: "Package archived. Partners have ordered it before, so it is kept for their history.",
          deleted: "Package deleted.",
        }}
      />
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
        <strong>How prices work:</strong> the partner pays our minimum price for each item (covers cost, delivery, payment fees and our margin). They must sell at the
        selling price, which adds their profit on top. Prices follow cost changes automatically.
      </div>

      {packages.length === 0 ? (
        <EmptyState
          action={
            <form action={createStarterPartnerPackages}>
              <button className={buttonClass}>Create starter packages for me</button>
            </form>
          }
          description="Start with six suggested packages (two each for small, medium and big businesses) built from your in-stock products. You can edit or delete them."
          title="No packages yet"
        />
      ) : (
        PACKAGE_TIERS.map((tier) => {
          const rows = packages.filter((entry) => entry.pkg.tier === tier);
          return (
            <section className="space-y-2" key={tier}>
              <h2 className="text-lg font-semibold text-slate-950">{PACKAGE_TIER_LABELS[tier]} partners</h2>
              {rows.length ? (
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {rows.map(({ pkg, price, available, unavailableItems }) => (
                    <article className="flex flex-col border border-slate-300 bg-white p-4 shadow-sm" key={pkg.id}>
                      <div className="flex items-start justify-between gap-2">
                        <Link className="font-semibold text-slate-950 hover:text-sky-700" href={`/admin/partnerships/packages/${pkg.id}`}>
                          {pkg.name}
                        </Link>
                        <StatusBadge value={pkg.status === "ACTIVE" ? "LIVE" : pkg.status} />
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        {pkg.items.map((item) => `${item.quantity} × ${item.product.name}`).join(", ") || "No products yet"}
                      </p>
                      {price.ok ? (
                        <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                          <div>
                            <dt className="text-xs text-slate-500">Partner pays</dt>
                            <dd className="font-semibold">{formatZar(price.partnerTotal.toString())}</dd>
                          </div>
                          <div>
                            <dt className="text-xs text-slate-500">Sells at</dt>
                            <dd className="font-semibold">{formatZar(price.sellingPrice.toString())}</dd>
                          </div>
                          <div>
                            <dt className="text-xs text-slate-500">Partner profit</dt>
                            <dd>
                              {formatZar(price.partnerProfit.toString())} ({price.partnerProfitPercent.toString()}%)
                            </dd>
                          </div>
                          <div>
                            <dt className="text-xs text-slate-500">Our profit</dt>
                            <dd>{formatZar(price.innozanziProfit.toString())}</dd>
                          </div>
                        </dl>
                      ) : (
                        <p className="mt-3 text-sm text-rose-700">{price.reason}</p>
                      )}
                      {!available && pkg.items.length ? <p className="mt-2 text-xs text-amber-700">Out of stock: {unavailableItems.join(", ")}. Partners cannot order it until restocked.</p> : null}
                      <div className="mt-auto flex flex-wrap gap-2 pt-3">
                        <Link className={secondaryButtonClass} href={`/admin/partnerships/packages/${pkg.id}`}>
                          Edit
                        </Link>
                        <form action={setPartnerPackageStatus}>
                          <input name="id" type="hidden" value={pkg.id} />
                          <input name="status" type="hidden" value={pkg.status === "ACTIVE" ? "DRAFT" : "ACTIVE"} />
                          <button className={secondaryButtonClass}>{pkg.status === "ACTIVE" ? "Hide" : "Publish"}</button>
                        </form>
                        <form action={deletePartnerPackage}>
                          <input name="id" type="hidden" value={pkg.id} />
                          <button className="px-3 py-2 text-sm font-semibold text-rose-700 hover:underline">{pkg._count.orders ? "Archive" : "Delete"}</button>
                        </form>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-slate-500">
                  No packages for {PACKAGE_TIER_LABELS[tier].toLowerCase()} partners.{" "}
                  <Link className="font-semibold text-sky-700" href={`/admin/partnerships/packages/new?tier=${tier}`}>
                    Add one →
                  </Link>
                </p>
              )}
            </section>
          );
        })
      )}
    </AdminPage>
  );
}
