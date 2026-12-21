import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/domain/auth/session";
import { createPartnerOffer, updatePartnerRequest } from "@/domain/partnerships/requests";
import { AdminPage, Panel, StatusBadge, inputClass, tableClass } from "@/components/admin/admin-ui";
import { FlashNotice } from "@/components/ui/flash-notice";
import { partnerTierForPartnership } from "@/domain/partner-sales/tier-service";
import { partnerWholesaleGuide } from "@/domain/partner-sales/tiers";
import { getCommerceSettings } from "@/domain/commerce/settings";
import { formatZar } from "@/lib/money";
export default async function RequestReview({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ status?: string; message?: string }>;
}) {
  const query = await searchParams;
  await requirePermission("partnership.request.view");
  const [request, products, staff] = await Promise.all([
    prisma.partnerRequest.findUnique({
      where: { id: (await params).id },
      include: {
        partnership: { include: { owner: true, partnershipType: true } },
        items: true,
        offers: { include: { items: true }, orderBy: { createdAt: "desc" } },
        activities: { orderBy: { createdAt: "desc" } },
      },
    }),
    prisma.product.findMany({
      where: { status: "PUBLISHED", deletedAt: null },
      select: { id: true, name: true, sku: true },
      orderBy: { name: "asc" },
      take: 500,
    }),
    prisma.user.findMany({
      where: {
        status: "ACTIVE",
        roles: { some: { role: { slug: { in: ["super-administrator", "administrator", "sales"] } } } },
      },
      select: { id: true, name: true, email: true },
    }),
  ]);
  if (!request) notFound();
  const [tier, settings] = await Promise.all([partnerTierForPartnership(request.partnershipId), getCommerceSettings()]);
  const linkedProductId = request.items.find((item) => item.productId)?.productId ?? null;
  const linkedProduct = linkedProductId
    ? await prisma.product.findUnique({
        where: { id: linkedProductId },
        select: { id: true, name: true, regularPrice: true, salePrice: true, saleStartsAt: true, saleEndsAt: true, costPrice: true },
      })
    : null;
  const safeGuide = (build: () => ReturnType<typeof partnerWholesaleGuide>) => {
    try {
      return build();
    } catch {
      return null;
    }
  };
  const guide = linkedProduct
    ? safeGuide(() => partnerWholesaleGuide({
        retailGross: String(
          linkedProduct.salePrice &&
            (!linkedProduct.saleStartsAt || linkedProduct.saleStartsAt <= new Date()) &&
            (!linkedProduct.saleEndsAt || linkedProduct.saleEndsAt > new Date())
            ? linkedProduct.salePrice
            : linkedProduct.regularPrice,
        ),
        cost: linkedProduct.costPrice ? String(linkedProduct.costPrice) : null,
        tier: tier.tier,
        settings,
      }))
    : null;
  return (
    <AdminPage
      title={request.requestNumber}
      description={`${request.partnership.partnershipType.name} · ${request.partnership.owner.name ?? request.partnership.owner.email}`}
      actions={<StatusBadge value={request.status} />}
    >
      <FlashNotice className="mb-4" message={query.message} status={query.status} successes={{ offer: "Offer sent to the partner.", updated: "Request updated." }} />
      <div className="grid gap-4 xl:grid-cols-[1.5fr_.7fr]">
        <div className="space-y-4">
          <Panel>
            <h2 className="font-bold">Partner requirement</h2>
            <p className="mt-3 whitespace-pre-wrap text-sm leading-6">{request.description}</p>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
              <div>
                <dt className="font-bold">Urgency</dt>
                <dd>{request.urgency}</dd>
              </div>
              <div>
                <dt className="font-bold">Target price</dt>
                <dd>{request.targetPrice ? `R ${request.targetPrice}` : "Not supplied"}</dd>
              </div>
              <div>
                <dt className="font-bold">Required date</dt>
                <dd>{request.requiredDate?.toLocaleDateString("en-ZA") ?? "Not supplied"}</dd>
              </div>
            </dl>
          </Panel>
          <Panel>
            <h2 className="font-bold">Assignment and response</h2>
            <form action={updatePartnerRequest} className="mt-4 grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="id" value={request.id} />
              <select className={inputClass} name="assignedToId" defaultValue={request.assignedToId ?? ""}>
                <option value="">Unassigned</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name ?? s.email}
                  </option>
                ))}
              </select>
              <select className={inputClass} name="status" defaultValue={request.status}>
                {[
                  "RECEIVED",
                  "ASSIGNED",
                  "SOURCING",
                  "AWAITING_SUPPLIER",
                  "RESPONSE_READY",
                  "CHANGES_REQUESTED",
                  "FULFILLED",
                  "CANCELLED",
                  "CLOSED",
                ].map((s) => (
                  <option key={s}>{s.replaceAll("_", " ")}</option>
                ))}
              </select>
              <textarea
                className={`${inputClass} min-h-24 sm:col-span-2`}
                name="adminResponse"
                defaultValue={request.adminResponse ?? ""}
                placeholder="Customer-facing response"
              />
              <textarea
                className={`${inputClass} min-h-20 sm:col-span-2`}
                name="internalNote"
                defaultValue={request.internalNote ?? ""}
                placeholder="Private supplier, cost or operational note"
              />
              <button className="bg-sky-700 px-4 py-2 font-bold text-white sm:col-span-2">
                Save and notify partner
              </button>
            </form>
          </Panel>
          <Panel>
            <h2 className="font-bold">Create commercial offer</h2>
            <div className="mt-3 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-950">
              <p>
                <strong>{tier.tier.label}</strong> · partner margin {tier.tier.commissionPercent}% · recommended unit price{" "}
                {tier.tier.maxRecommendedUnitPrice ? `up to ${formatZar(String(tier.tier.maxRecommendedUnitPrice))}` : "unrestricted"} · monthly sales{" "}
                {formatZar(tier.monthlyAverage.toString())}
              </p>
              {guide && linkedProduct ? (
                <p className="mt-1">
                  {linkedProduct.name}: retail {formatZar(guide.retailGross.toString())} → suggested partner price{" "}
                  <strong>{formatZar(guide.suggestedGross.toString())}</strong>
                  {guide.floorGross ? ` (protected floor ${formatZar(guide.floorGross.toString())})` : ""}.
                  {guide.marginLimited ? " The floor limits the partner margin on this product." : ""}
                </p>
              ) : (
                <p className="mt-1">Link a catalogue product to see the tier-based partner price.</p>
              )}
              {request.targetPrice ? <p className="mt-1">Partner target price: {formatZar(String(request.targetPrice))}{request.requiredMargin ? ` · needs ${request.requiredMargin}% margin` : ""}</p> : null}
            </div>
            <form action={createPartnerOffer} className="mt-4 grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="requestId" value={request.id} />
              <label className="sm:col-span-2">
                Proposed product
                <select className={inputClass} defaultValue={linkedProductId ?? ""} name="productId" required>
                  <option value="">Select product or approved alternative</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {p.sku}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Quantity
                <input
                  className={inputClass}
                  name="quantity"
                  type="number"
                  min="1"
                  defaultValue={request.items[0]?.quantity ?? 1}
                />
              </label>
              <label>
                Partner unit price (VAT incl.)
                <input
                  className={inputClass}
                  defaultValue={guide ? guide.suggestedGross.toFixed(2) : undefined}
                  name="unitPrice"
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                />
              </label>
              <label>
                Delivery total
                <input className={inputClass} name="deliveryTotal" type="number" min="0" step="0.01" defaultValue="0" />
              </label>
              <label>
                Valid until
                <input className={inputClass} name="validUntil" type="date" required />
              </label>
              <input className={inputClass} name="availability" placeholder="Stock availability" required />
              <input className={inputClass} name="leadTime" placeholder="Lead time" required />
              <input className={inputClass} name="deliveryEstimate" placeholder="Delivery estimate" required />
              <textarea
                className={`${inputClass} min-h-24 sm:col-span-2`}
                name="commercialTerms"
                placeholder="Commercial terms and conditions"
                required
              />
              <button className="bg-emerald-700 px-4 py-2 font-bold text-white sm:col-span-2">
                Send offer to partner
              </button>
            </form>
          </Panel>
          {request.offers.length ? (
            <Panel>
              <h2 className="font-bold">Offer history</h2>
              <table className={`${tableClass} mt-3`}>
                <thead>
                  <tr>
                    <th>Offer</th>
                    <th>Total</th>
                    <th>Status</th>
                    <th>Validity</th>
                  </tr>
                </thead>
                <tbody>
                  {request.offers.map((o) => (
                    <tr key={o.id}>
                      <td>{o.offerNumber}</td>
                      <td>R {o.grandTotal.toString()}</td>
                      <td>{o.status}</td>
                      <td>{o.validUntil.toLocaleDateString("en-ZA")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          ) : null}
        </div>
        <aside>
          <Panel>
            <h2 className="font-bold">Activity history</h2>
            <div className="mt-4 space-y-4">
              {request.activities.map((a) => (
                <div className="border-l-2 border-sky-500 pl-3" key={a.id}>
                  <p className="text-sm font-semibold">{a.action.replaceAll("_", " ")}</p>
                  {a.publicNote ? <p className="text-xs text-slate-600">Public: {a.publicNote}</p> : null}
                  {a.internalNote ? <p className="text-xs text-red-700">Internal: {a.internalNote}</p> : null}
                  <p className="text-xs text-slate-400">{a.createdAt.toLocaleString("en-ZA")}</p>
                </div>
              ))}
            </div>
          </Panel>
        </aside>
      </div>
    </AdminPage>
  );
}
