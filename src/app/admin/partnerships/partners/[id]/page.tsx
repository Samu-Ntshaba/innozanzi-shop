import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminPage, Panel, StatusBadge, buttonClass, inputClass, secondaryButtonClass, tableClass } from "@/components/admin/admin-ui";
import { PartnerSetupChecklist } from "@/components/admin/partner-setup-checklist";
import { FlashNotice } from "@/components/ui/flash-notice";
import { requirePermission } from "@/domain/auth/session";
import { changePartnershipStatus } from "@/domain/partnerships/actions";
import { addPartnerBenefit, addPartnerCommercialTerm } from "@/domain/partnerships/admin-actions";
import { setPartnerPackageTier } from "@/domain/partner-packages/actions";
import { partnerPackageTier } from "@/domain/partner-packages/service";
import { partnerSetup } from "@/domain/partnerships/setup";
import { partnerTierForPartnership } from "@/domain/partner-sales/tier-service";
import { prisma } from "@/lib/prisma";
import { formatZar } from "@/lib/money";

const TERM_TYPES: { value: string; label: string }[] = [
  { value: "STANDARD_DISCOUNT", label: "Standard discount" },
  { value: "CATEGORY_DISCOUNT", label: "Category discount" },
  { value: "PRODUCT_PRICE", label: "Product price" },
  { value: "QUANTITY_PRICE", label: "Quantity price" },
  { value: "PAYMENT_TERMS", label: "Payment terms" },
  { value: "DELIVERY_TERMS", label: "Delivery terms" },
  { value: "SINGLE_ITEM_PERMISSION", label: "Single item permission" },
  { value: "OTHER", label: "Other" },
];


export default async function PartnerDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ status?: string; message?: string }>;
}) {
  await requirePermission("partnership.view");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const partner = await prisma.partnership.findUnique({
    where: { id },
    include: {
      owner: true,
      partnershipType: true,
      accountManager: true,
      sourceApplication: { select: { registeredBusinessName: true, tradingName: true, representativePhone: true } },
      benefits: true,
      commercialTerms: true,
      requests: { orderBy: { createdAt: "desc" }, take: 10 },
      packageOrders: { orderBy: { createdAt: "desc" }, take: 10, include: { package: { select: { name: true } }, quotation: { select: { quotationNumber: true, status: true } } } },
      reviews: { orderBy: { dueAt: "asc" } },
    },
  });
  if (!partner) notFound();
  const [setup, tier, size] = await Promise.all([
    partnerSetup(partner.id),
    partnerTierForPartnership(partner.id).catch(() => null),
    partnerPackageTier(partner),
  ]);
  const business = partner.sourceApplication.tradingName ?? partner.sourceApplication.registeredBusinessName;
  const base = `/admin/partnerships/partners/${partner.id}`;

  return (
    <AdminPage
      title={business ?? partner.owner.name ?? partner.owner.email}
      description={`${partner.partnerNumber} · ${partner.partnershipType.name}`}
      actions={
        <>
          <Link className={secondaryButtonClass} href={`${base}/agreement`}>Agreement</Link>
          <Link className={secondaryButtonClass} href={`${base}/sales-channel`}>Storefront</Link>
          <StatusBadge value={partner.status} />
        </>
      }
    >
      <FlashNotice
        message={query.message}
        status={query.status}
        successes={{ term: "Commercial term added.", benefit: "Benefit added.", tier: "Business size updated. Their packages changed to match.", "status-changed": "Partnership status updated and the partner notified." }}
      />
      {setup ? <PartnerSetupChecklist setup={setup} /> : null}

      <div className="grid gap-4 xl:grid-cols-[1.5fr_.7fr]">
        <div className="space-y-4">
          <section className="border border-slate-300 bg-white p-4 shadow-sm" id="size">
            <h2 className="font-semibold text-slate-950">Business size</h2>
            <p className="text-xs text-slate-500">Decides which packages this partner sees.</p>
            <form action={setPartnerPackageTier} className="mt-3 flex flex-wrap items-center gap-2">
              <input name="partnershipId" type="hidden" value={partner.id} />
              {(["SMALL", "MEDIUM", "BIG"] as const).map((value) => (
                <label className="flex cursor-pointer items-center gap-2 border border-slate-300 px-3 py-2 text-sm font-semibold has-[:checked]:border-sky-700 has-[:checked]:bg-sky-50" key={value}>
                  <input defaultChecked={(partner.packageTier ?? size) === value} name="tier" type="radio" value={value} />
                  {value === "SMALL" ? "Small" : value === "MEDIUM" ? "Medium" : "Big"}
                </label>
              ))}
              <button className={secondaryButtonClass}>Save size</button>
              {!partner.packageTier ? <span className="text-xs text-amber-700">Not set yet: suggested from their sales.</span> : null}
            </form>
          </section>
          <Panel title="Package orders" actions={<Link className="text-sm font-semibold text-sky-700" href="/admin/partnerships/packages">Packages →</Link>}>
            {partner.packageOrders.length ? (
              <table className={tableClass}>
                <thead>
                  <tr>
                    <th>Package</th>
                    <th>Date</th>
                    <th>They paid</th>
                    <th>Quotation</th>
                  </tr>
                </thead>
                <tbody>
                  {partner.packageOrders.map((order) => (
                    <tr key={order.id}>
                      <td>
                        {order.quantity} × {order.package.name}
                      </td>
                      <td>{order.createdAt.toLocaleDateString("en-ZA")}</td>
                      <td>{formatZar(order.partnerTotal.toString())}</td>
                      <td>
                        {order.quotation.quotationNumber} <StatusBadge value={order.quotation.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-sm text-slate-500">No package orders yet.</p>
            )}
          </Panel>
          {partner.requests.length ? (
            <details className="border border-slate-300 bg-white shadow-sm">
              <summary className="cursor-pointer px-4 py-3 font-semibold">Older product requests ({partner.requests.length})</summary>
              <ul className="divide-y border-t border-slate-200 text-sm">
                {partner.requests.map((request) => (
                  <li className="flex items-center justify-between gap-2 px-4 py-2" key={request.id}>
                    <Link className="text-sky-700" href={`/admin/partnerships/requests/${request.id}`}>
                      {request.title}
                    </Link>
                    <StatusBadge value={request.status} />
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>

        <Panel title="Contact">
          <dl className="space-y-2 text-sm">
            <div>
              <dt className="text-xs font-semibold text-slate-500">Partner</dt>
              <dd>{partner.owner.name ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-slate-500">Email</dt>
              <dd><a className="text-sky-700 underline" href={`mailto:${partner.owner.email}`}>{partner.owner.email}</a></dd>
            </div>
            {partner.sourceApplication.representativePhone ? (
              <div>
                <dt className="text-xs font-semibold text-slate-500">Phone</dt>
                <dd>{partner.sourceApplication.representativePhone}</dd>
              </div>
            ) : null}
            <div>
              <dt className="text-xs font-semibold text-slate-500">Account manager</dt>
              <dd>{partner.accountManager?.name ?? partner.accountManager?.email ?? "Not assigned"}</dd>
            </div>
            {tier ? (
              <div>
                <dt className="text-xs font-semibold text-slate-500">Trader tier</dt>
                <dd>
                  {tier.tier.label} · {tier.tier.commissionPercent}% margin · {formatZar(tier.monthlyAverage.toString())}/month
                </dd>
              </div>
            ) : null}
          </dl>
        </Panel>
      </div>

      <details className="border border-slate-300 bg-white shadow-sm">
        <summary className="cursor-pointer px-4 py-3 font-semibold">
          Commercial terms <span className="text-sm font-normal text-slate-500">({partner.commercialTerms.length})</span>
        </summary>
        <div className="border-t border-slate-200 p-4">
          {partner.commercialTerms.length ? (
            <table className={tableClass}>
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Term</th>
                  <th>Value</th>
                  <th>Valid until</th>
                </tr>
              </thead>
              <tbody>
                {partner.commercialTerms.map((term) => (
                  <tr key={term.id}>
                    <td>{TERM_TYPES.find((type) => type.value === term.type)?.label ?? term.type}</td>
                    <td>{term.title}</td>
                    <td>{term.value}</td>
                    <td>{term.validUntil?.toLocaleDateString("en-ZA") ?? "Ongoing"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-slate-500">No special terms. Standard tier pricing applies.</p>
          )}
          <form action={addPartnerCommercialTerm} className="mt-4 grid gap-2 sm:grid-cols-2">
            <input name="partnershipId" type="hidden" value={partner.id} />
            <label className="text-sm font-semibold">
              Type
              <select className={`${inputClass} mt-1 w-full`} name="type">
                {TERM_TYPES.map((type) => (
                  <option key={type.value} value={type.value}>{type.label}</option>
                ))}
              </select>
            </label>
            <label className="text-sm font-semibold">
              Title
              <input className={`${inputClass} mt-1 w-full`} name="title" placeholder="e.g. 30-day account" required />
            </label>
            <label className="text-sm font-semibold">
              Value
              <input className={`${inputClass} mt-1 w-full`} name="value" placeholder="e.g. Payment within 30 days" required />
            </label>
            <label className="text-sm font-semibold">
              Minimum quantity <span className="font-normal text-slate-500">(optional)</span>
              <input className={`${inputClass} mt-1 w-full`} min="1" name="minimumQty" type="number" />
            </label>
            <label className="text-sm font-semibold">
              Valid until <span className="font-normal text-slate-500">(optional)</span>
              <input className={`${inputClass} mt-1 w-full`} name="validUntil" type="date" />
            </label>
            <div className="flex items-end">
              <button className={buttonClass}>Add term</button>
            </div>
          </form>
        </div>
      </details>

      <details className="border border-slate-300 bg-white shadow-sm">
        <summary className="cursor-pointer px-4 py-3 font-semibold">
          Benefits <span className="text-sm font-normal text-slate-500">({partner.benefits.length})</span>
        </summary>
        <div className="border-t border-slate-200 p-4">
          <div className="space-y-3">
            {partner.benefits.map((benefit) => (
              <div className="border-l-2 border-emerald-500 pl-3" key={benefit.id}>
                <strong>{benefit.name}</strong>
                <p className="text-sm text-slate-600">{benefit.description}</p>
              </div>
            ))}
          </div>
          <form action={addPartnerBenefit} className="mt-4 grid gap-2">
            <input name="partnershipId" type="hidden" value={partner.id} />
            <input className={inputClass} name="name" placeholder="Benefit name" required />
            <textarea className={`${inputClass} min-h-20`} name="description" placeholder="What the partner gets" required />
            <div>
              <button className={buttonClass}>Add benefit</button>
            </div>
          </form>
        </div>
      </details>

      <details className="border border-slate-300 bg-white shadow-sm" id="access">
        <summary className="cursor-pointer px-4 py-3 font-semibold">Suspend, reinstate or terminate</summary>
        <div className="border-t border-slate-200 p-4">
          <form action={changePartnershipStatus} className="grid max-w-xl gap-3">
            <input name="id" type="hidden" value={partner.id} />
            <select className={inputClass} name="status">
              <option value="APPROVED">Reinstate / approve</option>
              <option value="SUSPENDED">Suspend</option>
              <option value="TERMINATED">Terminate (cannot be undone)</option>
            </select>
            <textarea className={`${inputClass} min-h-20`} name="reason" placeholder="Reason (the partner will see this)" required />
            <div>
              <button className="border border-red-300 bg-red-50 px-4 py-2 font-bold text-red-800">Change status</button>
            </div>
          </form>
          {partner.reviews.length ? (
            <div className="mt-4 text-sm">
              <p className="font-semibold">Scheduled reviews</p>
              {partner.reviews.map((review) => (
                <p className="text-slate-600" key={review.id}>
                  {review.reviewType.replaceAll("_", " ").toLowerCase()} · {review.dueAt.toLocaleDateString("en-ZA")}
                </p>
              ))}
            </div>
          ) : null}
        </div>
      </details>
    </AdminPage>
  );
}
