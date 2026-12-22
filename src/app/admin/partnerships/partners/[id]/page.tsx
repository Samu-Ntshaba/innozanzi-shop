import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminPage, Panel, StatusBadge, buttonClass, inputClass, secondaryButtonClass, tableClass } from "@/components/admin/admin-ui";
import { PartnerSetupChecklist } from "@/components/admin/partner-setup-checklist";
import { FlashNotice } from "@/components/ui/flash-notice";
import { requirePermission } from "@/domain/auth/session";
import { changePartnershipStatus } from "@/domain/partnerships/actions";
import { addPartnerBenefit, addPartnerCommercialTerm } from "@/domain/partnerships/admin-actions";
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

const OPEN_REQUEST = ["SUBMITTED", "RECEIVED", "ASSIGNED", "SOURCING", "AWAITING_SUPPLIER", "RESPONSE_READY", "CHANGES_REQUESTED"];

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
      reviews: { orderBy: { dueAt: "asc" } },
    },
  });
  if (!partner) notFound();
  const [setup, tier] = await Promise.all([
    partnerSetup(partner.id),
    partnerTierForPartnership(partner.id).catch(() => null),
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
          <Link className={secondaryButtonClass} href={`${base}/sales-channel/catalogue`}>Products</Link>
          <StatusBadge value={partner.status} />
        </>
      }
    >
      <FlashNotice
        message={query.message}
        status={query.status}
        successes={{ term: "Commercial term added.", benefit: "Benefit added.", "status-changed": "Partnership status updated and the partner notified." }}
      />
      {setup ? <PartnerSetupChecklist setup={setup} /> : null}

      <div className="grid gap-4 xl:grid-cols-[1.5fr_.7fr]">
        <Panel
          title="Product requests"
          actions={<Link className="text-sm font-semibold text-sky-700" href="/admin/partnerships/requests">All requests →</Link>}
        >
          {partner.requests.length ? (
            <table className={tableClass}>
              <thead>
                <tr>
                  <th>Request</th>
                  <th>Date</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {partner.requests.map((request) => (
                  <tr key={request.id}>
                    <td>
                      <span className="font-semibold">{request.title}</span>
                      <br />
                      <span className="text-xs text-slate-500">{request.requestNumber}</span>
                    </td>
                    <td>{request.createdAt.toLocaleDateString("en-ZA")}</td>
                    <td><StatusBadge value={request.status} /></td>
                    <td className="text-right">
                      <Link className="font-semibold text-sky-700" href={`/admin/partnerships/requests/${request.id}`}>
                        {OPEN_REQUEST.includes(request.status) ? "Respond →" : "Open →"}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-slate-500">No product requests yet.</p>
          )}
        </Panel>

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
