import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminPage, Panel, StatusBadge, buttonClass, inputClass, secondaryButtonClass } from "@/components/admin/admin-ui";
import { FlashNotice } from "@/components/ui/flash-notice";
import { requirePermission } from "@/domain/auth/session";
import { getCommerceSettings } from "@/domain/commerce/settings";
import { partnerTierForPartnership } from "@/domain/partner-sales/tier-service";
import { partnerWholesaleGuide } from "@/domain/partner-sales/tiers";
import { createPartnerOffer, updatePartnerRequest } from "@/domain/partnerships/requests";
import { prisma } from "@/lib/prisma";
import { formatZar } from "@/lib/money";

const OPEN = ["SUBMITTED", "RECEIVED", "ASSIGNED", "SOURCING", "AWAITING_SUPPLIER", "RESPONSE_READY", "CHANGES_REQUESTED"];
const CAN_OFFER = [...OPEN, "OFFER_SENT", "DECLINED"];

const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: "RECEIVED", label: "Received" },
  { value: "ASSIGNED", label: "Assigned" },
  { value: "SOURCING", label: "Sourcing" },
  { value: "AWAITING_SUPPLIER", label: "Waiting for supplier" },
  { value: "RESPONSE_READY", label: "Response ready" },
  { value: "CHANGES_REQUESTED", label: "Changes requested" },
  { value: "FULFILLED", label: "Fulfilled" },
  { value: "CANCELLED", label: "Cancelled" },
  { value: "CLOSED", label: "Closed" },
];

function inDays(days: number) {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

function activePrice(product: { regularPrice: unknown; salePrice: unknown; saleStartsAt: Date | null; saleEndsAt: Date | null }) {
  const now = new Date();
  const onSale = product.salePrice && (!product.saleStartsAt || product.saleStartsAt <= now) && (!product.saleEndsAt || product.saleEndsAt > now);
  return String(onSale ? product.salePrice : product.regularPrice);
}

export default async function RequestReview({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ status?: string; message?: string }>;
}) {
  await requirePermission("partnership.request.view");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const [request, products, staff] = await Promise.all([
    prisma.partnerRequest.findUnique({
      where: { id },
      include: {
        partnership: { include: { owner: true, partnershipType: true, sourceApplication: { select: { tradingName: true, registeredBusinessName: true } } } },
        items: true,
        offers: { orderBy: { createdAt: "desc" } },
        activities: { orderBy: { createdAt: "desc" }, take: 20 },
      },
    }),
    prisma.product.findMany({
      where: { status: "PUBLISHED", deletedAt: null },
      select: { id: true, name: true, sku: true },
      orderBy: { name: "asc" },
      take: 500,
    }),
    prisma.user.findMany({
      where: { status: "ACTIVE", roles: { some: { role: { slug: { in: ["super-administrator", "administrator", "sales"] } } } } },
      select: { id: true, name: true, email: true },
    }),
  ]);
  if (!request) notFound();

  const [tier, settings] = await Promise.all([
    partnerTierForPartnership(request.partnershipId).catch(() => null),
    getCommerceSettings(),
  ]);
  const linkedProductId = request.items.find((item) => item.productId)?.productId ?? null;
  const linkedProduct = linkedProductId
    ? await prisma.product.findUnique({
        where: { id: linkedProductId },
        select: { id: true, name: true, regularPrice: true, salePrice: true, saleStartsAt: true, saleEndsAt: true, costPrice: true, stockStatus: true },
      })
    : null;
  let guide: ReturnType<typeof partnerWholesaleGuide> | null = null;
  if (linkedProduct && tier) {
    try {
      guide = partnerWholesaleGuide({
        retailGross: activePrice(linkedProduct),
        cost: linkedProduct.costPrice ? String(linkedProduct.costPrice) : null,
        tier: tier.tier,
        settings,
      });
    } catch {
      guide = null;
    }
  }

  const partnerName = request.partnership.sourceApplication.tradingName ?? request.partnership.sourceApplication.registeredBusinessName ?? request.partnership.owner.name ?? request.partnership.owner.email;
  const latestOffer = request.offers[0] ?? null;
  const totalQuantity = request.items.reduce((sum, item) => sum + item.quantity, 0) || 1;
  const isOpen = OPEN.includes(request.status);
  const canOffer = CAN_OFFER.includes(request.status);

  const nextStep = (() => {
    if (request.status === "OFFER_SENT" && latestOffer)
      return { tone: "amber", title: "Waiting for the partner", text: `Offer ${latestOffer.offerNumber} (${formatZar(latestOffer.grandTotal.toString())}) was sent. It is valid until ${latestOffer.validUntil.toLocaleDateString("en-ZA")}. You can send a revised offer below if needed.` };
    if (request.status === "CHANGES_REQUESTED")
      return { tone: "sky", title: "The partner asked for changes", text: "Read their note in the activity list, then send a revised offer." };
    if (request.status === "DECLINED")
      return { tone: "amber", title: "The partner declined the offer", text: "Send a new offer if you can improve it, or close the request." };
    if (["ACCEPTED", "CONVERTED_TO_QUOTATION", "CONVERTED_TO_ORDER"].includes(request.status))
      return { tone: "emerald", title: "Accepted", text: "The partner accepted the offer. A quotation was created in their account for payment." };
    if (["FULFILLED", "CANCELLED", "CLOSED"].includes(request.status))
      return { tone: "slate", title: "This request is closed", text: "No further action is needed." };
    return { tone: "sky", title: "Reply to this request", text: "Check the price below and send the offer. If you can't supply it, decline it with a reason." };
  })();
  const toneClass: Record<string, string> = {
    sky: "border-sky-200 bg-sky-50",
    amber: "border-amber-200 bg-amber-50",
    emerald: "border-emerald-200 bg-emerald-50",
    slate: "border-slate-200 bg-slate-50",
  };

  return (
    <AdminPage
      title={request.title}
      description={`${request.requestNumber} · from ${partnerName} · ${request.createdAt.toLocaleDateString("en-ZA")}`}
      actions={
        <>
          <Link className={secondaryButtonClass} href={`/admin/partnerships/partners/${request.partnershipId}`}>
            Partner record
          </Link>
          <StatusBadge value={request.status} />
        </>
      }
    >
      <FlashNotice
        message={query.message}
        status={query.status}
        successes={{
          offer: "Offer sent. The partner has been emailed and can accept it in their workspace.",
          updated: "Request updated and the partner notified.",
          declined: "Request declined. The partner has been told why.",
        }}
      />

      <div className={`rounded-lg border p-4 ${toneClass[nextStep.tone]}`}>
        <p className="font-semibold text-slate-950">{nextStep.title}</p>
        <p className="text-sm text-slate-700">{nextStep.text}</p>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.4fr_.8fr]">
        <div className="space-y-4">
          <Panel title="What they need">
            {request.items.length ? (
              <ul className="divide-y divide-slate-100">
                {request.items.map((item) => (
                  <li className="flex items-center justify-between gap-3 py-2 text-sm" key={item.id}>
                    <span>
                      <span className="font-semibold">{item.description}</span>
                      {item.sku ? <span className="text-slate-500"> · {item.sku}</span> : null}
                    </span>
                    <span className="whitespace-nowrap font-semibold">× {item.quantity}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {request.description ? <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{request.description}</p> : null}
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-xs font-semibold text-slate-500">Urgency</dt>
                <dd>{request.urgency.charAt(0) + request.urgency.slice(1).toLowerCase()}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-slate-500">Their target price</dt>
                <dd>{request.targetPrice ? formatZar(String(request.targetPrice)) : "Not given"}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-slate-500">Needed by</dt>
                <dd>{request.requiredDate?.toLocaleDateString("en-ZA") ?? "Not given"}</dd>
              </div>
            </dl>
          </Panel>

          {canOffer ? (
            <Panel title={latestOffer ? "Send a revised offer" : "Send an offer"} description="The partner accepts it in their workspace and pays the quotation that follows.">
              {tier ? (
                <p className="mb-4 rounded border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
                  <strong>{tier.tier.label}</strong> partner · {tier.tier.commissionPercent}% margin.{" "}
                  {guide && linkedProduct ? (
                    <>
                      {linkedProduct.name} retails at {formatZar(guide.retailGross.toString())}; suggested partner price{" "}
                      <strong>{formatZar(guide.suggestedGross.toString())}</strong> each{guide.marginLimited ? " (limited by our minimum price)" : ""}.
                    </>
                  ) : (
                    "Pick the product to see the suggested partner price after saving."
                  )}
                </p>
              ) : null}
              <form action={createPartnerOffer} className="grid gap-3 sm:grid-cols-2">
                <input name="requestId" type="hidden" value={request.id} />
                <label className="text-sm font-semibold sm:col-span-2">
                  Product
                  <select className={`${inputClass} mt-1 w-full`} defaultValue={linkedProductId ?? ""} name="productId" required>
                    <option value="">Choose the product (or an alternative)</option>
                    {products.map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.name} · {product.sku}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-sm font-semibold">
                  Quantity
                  <input className={`${inputClass} mt-1 w-full`} defaultValue={totalQuantity} min="1" name="quantity" required type="number" />
                </label>
                <label className="text-sm font-semibold">
                  Price per unit (incl. VAT)
                  <input
                    className={`${inputClass} mt-1 w-full`}
                    defaultValue={guide ? guide.suggestedGross.toFixed(2) : undefined}
                    min="0.01"
                    name="unitPrice"
                    placeholder="R"
                    required
                    step="0.01"
                    type="number"
                  />
                </label>
                <label className="text-sm font-semibold">
                  Delivery fee <span className="font-normal text-slate-500">(R0 if free)</span>
                  <input className={`${inputClass} mt-1 w-full`} defaultValue="0" min="0" name="deliveryTotal" step="0.01" type="number" />
                </label>
                <label className="text-sm font-semibold">
                  Offer valid until
                  <input className={`${inputClass} mt-1 w-full`} defaultValue={inDays(7)} min={inDays(0)} name="validUntil" type="date" />
                </label>
                <details className="border border-slate-200 p-3 sm:col-span-2">
                  <summary className="cursor-pointer text-sm font-semibold text-sky-700">Stock, delivery and terms (optional)</summary>
                  <div className="mt-3 grid gap-3 sm:grid-cols-3">
                    <label className="text-sm font-semibold">
                      Stock
                      <input className={`${inputClass} mt-1 w-full`} defaultValue={linkedProduct?.stockStatus === "OUT_OF_STOCK" ? "Back-order" : "In stock"} name="availability" />
                    </label>
                    <label className="text-sm font-semibold">
                      Lead time
                      <input className={`${inputClass} mt-1 w-full`} defaultValue="2–5 working days" name="leadTime" />
                    </label>
                    <label className="text-sm font-semibold">
                      Delivery
                      <input className={`${inputClass} mt-1 w-full`} defaultValue="Within 5 working days of payment" name="deliveryEstimate" />
                    </label>
                    <label className="text-sm font-semibold sm:col-span-3">
                      Terms
                      <textarea
                        className={`${inputClass} mt-1 min-h-20 w-full`}
                        defaultValue="Prices include VAT. Stock is reserved once the resulting quotation is paid. Standard Innozanzi terms and warranty apply."
                        name="commercialTerms"
                      />
                    </label>
                  </div>
                </details>
                <div className="sm:col-span-2">
                  <button className={buttonClass}>Send offer to partner</button>
                </div>
              </form>
            </Panel>
          ) : null}

          {isOpen ? (
            <Panel title="Can't supply it?">
              <form action={updatePartnerRequest} className="grid gap-3">
                <input name="id" type="hidden" value={request.id} />
                <input name="status" type="hidden" value="CANCELLED" />
                <textarea className={`${inputClass} min-h-20`} name="adminResponse" placeholder="Tell the partner why, and suggest an alternative if you have one." required />
                <div>
                  <button className="border border-rose-300 bg-rose-50 px-4 py-2 text-sm font-bold text-rose-800">Decline request</button>
                </div>
              </form>
            </Panel>
          ) : null}
        </div>

        <aside className="space-y-4">
          {request.offers.length ? (
            <Panel title="Offers sent">
              <ul className="space-y-2 text-sm">
                {request.offers.map((offer) => (
                  <li className="flex items-center justify-between gap-2" key={offer.id}>
                    <span>
                      <span className="font-semibold">{formatZar(offer.grandTotal.toString())}</span>
                      <span className="block text-xs text-slate-500">
                        {offer.offerNumber} · until {offer.validUntil.toLocaleDateString("en-ZA")}
                      </span>
                    </span>
                    <StatusBadge value={offer.status} />
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}

          <details className="border border-slate-300 bg-white shadow-sm">
            <summary className="cursor-pointer px-4 py-3 font-semibold">Assign, status and notes</summary>
            <form action={updatePartnerRequest} className="grid gap-3 border-t border-slate-200 p-4">
              <input name="id" type="hidden" value={request.id} />
              <label className="text-sm font-semibold">
                Handled by
                <select className={`${inputClass} mt-1 w-full`} defaultValue={request.assignedToId ?? ""} name="assignedToId">
                  <option value="">Nobody yet</option>
                  {staff.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.name ?? member.email}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-semibold">
                Status
                <select className={`${inputClass} mt-1 w-full`} defaultValue={STATUS_OPTIONS.some((option) => option.value === request.status) ? request.status : "RECEIVED"} name="status">
                  {STATUS_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-semibold">
                Message to partner
                <textarea className={`${inputClass} mt-1 min-h-20 w-full`} defaultValue={request.adminResponse ?? ""} name="adminResponse" />
              </label>
              <label className="text-sm font-semibold">
                Private note <span className="font-normal text-slate-500">(staff only)</span>
                <textarea className={`${inputClass} mt-1 min-h-16 w-full`} defaultValue={request.internalNote ?? ""} name="internalNote" />
              </label>
              <button className={secondaryButtonClass}>Save</button>
            </form>
          </details>

          <Panel title="Activity">
            {request.activities.length ? (
              <div className="space-y-3">
                {request.activities.map((activity) => (
                  <div className="border-l-2 border-sky-500 pl-3" key={activity.id}>
                    <p className="text-sm font-semibold">{activity.action.replaceAll("_", " ").toLowerCase().replace(/^./, (c) => c.toUpperCase())}</p>
                    {activity.publicNote ? <p className="text-xs text-slate-600">{activity.publicNote}</p> : null}
                    {activity.internalNote ? <p className="text-xs text-rose-700">Private: {activity.internalNote}</p> : null}
                    <p className="text-xs text-slate-400">{activity.createdAt.toLocaleString("en-ZA")}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-500">No activity yet.</p>
            )}
          </Panel>
        </aside>
      </div>
    </AdminPage>
  );
}
