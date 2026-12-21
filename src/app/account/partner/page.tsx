import Link from "next/link";
import { redirect } from "next/navigation";
import Decimal from "decimal.js";
import {
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  Circle,
  ExternalLink,
  FileSignature,
  LayoutGrid,
  PackageSearch,
  Receipt,
  ShoppingBag,
  Store,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { requireUser } from "@/domain/auth/session";
import { partnerSalesReadiness } from "@/domain/partner-sales/access";
import { partnerProductRecommendations, partnerTierForPartnership } from "@/domain/partner-sales/tier-service";
import { effectiveDefaultCommission, partnerAffordabilityBand } from "@/domain/partner-sales/tiers";
import { formatZar } from "@/lib/money";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const OPEN_REQUEST_STATUSES = ["FULFILLED", "CANCELLED", "CLOSED", "DECLINED", "CONVERTED_TO_ORDER"];
const CLOSED_CASE_STATUSES = ["COMPLETED", "DECLINED", "EXPIRED", "CANCELLED", "REFUNDED"] as const;
const label = (value: string) => value.replaceAll("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

export default async function PartnerWorkspace({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const ctx = await requireUser();
  const query = await searchParams;
  const partnerships = await prisma.partnership.findMany({
    where: { userId: ctx.user.id },
    include: {
      partnershipType: true,
      accountManager: { select: { name: true, email: true } },
      benefits: { where: { isActive: true } },
      commercialTerms: { where: { isActive: true } },
      requests: { orderBy: { createdAt: "desc" }, take: 5 },
      agreement: { select: { status: true, agreementNumber: true, expiresAt: true } },
      salesProfile: {
        select: {
          id: true,
          status: true,
          publicSlug: true,
          displayName: true,
          publicCatalogueEnabled: true,
          defaultCommissionMethod: true,
          defaultCommissionValue: true,
          _count: { select: { catalogueAssignments: { where: { status: "ACTIVE" } }, showcases: { where: { status: "ACTIVE" } } } },
        },
      },
      sourceApplication: { select: { productCategories: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  if (!partnerships.length) redirect("/account/partnership");
  const partner =
    partnerships.find((item) => item.status === "APPROVED") ??
    partnerships.find((item) => item.status === "CONDITIONALLY_APPROVED") ??
    partnerships[0];

  if (!["APPROVED", "CONDITIONALLY_APPROVED"].includes(partner.status)) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-10">
        <p className="text-xs font-bold uppercase tracking-wider text-sky-700">Partner workspace</p>
        <h1 className="mt-2 text-3xl font-black">Your partnership is {label(partner.status).toLowerCase()}</h1>
        <p className="mt-3 text-slate-600">
          Partner reference {partner.partnerNumber}. Your sales history remains on record. Contact{" "}
          {partner.accountManager ? (
            <a className="font-semibold text-sky-700 underline" href={`mailto:${partner.accountManager.email}`}>
              {partner.accountManager.name ?? partner.accountManager.email}
            </a>
          ) : (
            <Link className="font-semibold text-sky-700 underline" href="/account/support">
              Innozanzi support
            </Link>
          )}{" "}
          to discuss reinstatement.
        </p>
      </main>
    );
  }

  const now = new Date();
  const [readiness, tier, caseGroups, awaitingReview, commissionGroups] = await Promise.all([
    partnerSalesReadiness(ctx.user.id, now),
    partnerTierForPartnership(partner.id, prisma, now),
    prisma.partnerQuoteCase.groupBy({ by: ["status"], where: { partnershipId: partner.id }, _count: { _all: true } }),
    prisma.partnerQuoteCase.count({ where: { partnershipId: partner.id, status: "PARTNER_REVIEW" } }),
    prisma.partnerCommission.groupBy({ by: ["status"], where: { partnershipId: partner.id }, _sum: { currentAmount: true } }),
  ]);
  const recommendations = await partnerProductRecommendations({
    evaluation: tier,
    interests: partner.sourceApplication?.productCategories ?? [],
  });

  const profile = partner.salesProfile;
  const openCases = caseGroups
    .filter((group) => !(CLOSED_CASE_STATUSES as readonly string[]).includes(group.status))
    .reduce((sum, group) => sum + group._count._all, 0);
  const commissionSum = (statuses: string[]) =>
    commissionGroups
      .filter((group) => statuses.includes(group.status))
      .reduce((sum, group) => sum.plus(String(group._sum.currentAmount ?? 0)), new Decimal(0));
  const pendingCommission = commissionSum(["ESTIMATED", "LOCKED_ON_PAYMENT", "PENDING_COMPLETION", "HELD"]);
  const payableCommission = commissionSum(["PAYABLE", "INCLUDED_IN_BATCH"]);
  const paidCommission = commissionSum(["PAID"]);
  const margin = profile
    ? effectiveDefaultCommission({ method: profile.defaultCommissionMethod, value: String(profile.defaultCommissionValue) }, tier.tier)
    : effectiveDefaultCommission({ method: "PERCENTAGE", value: 0 }, tier.tier);
  const band = partnerAffordabilityBand(tier.tier);
  const storefrontLive = Boolean(readiness.ready && profile?.status === "ACTIVE" && profile.publicCatalogueEnabled);
  const agreementActive = partner.agreement?.status === "ACTIVE";
  const openRequests = partner.requests.filter((request) => !OPEN_REQUEST_STATUSES.includes(request.status)).length;

  const checklist = [
    { done: true, title: "Partnership approved", detail: `${partner.partnershipType.name} · ${partner.partnerNumber}` },
    {
      done: agreementActive,
      title: "Partnership agreement signed",
      detail: agreementActive
        ? `Agreement ${partner.agreement?.agreementNumber} is active.`
        : partner.agreement?.status === "AWAITING_PARTNER_SIGNATURE"
          ? "Your signature is required."
          : partner.agreement
            ? "Awaiting Innozanzi's countersignature."
            : "Innozanzi will issue your agreement.",
      href: partner.agreement ? "/account/partner/agreement" : undefined,
      action: partner.agreement?.status === "AWAITING_PARTNER_SIGNATURE" ? "Sign agreement" : "View agreement",
    },
    {
      done: profile?.status === "ACTIVE",
      title: "Sales profile approved",
      detail: profile
        ? profile.status === "ACTIVE"
          ? `${profile.displayName} is approved.`
          : `Status: ${label(profile.status)}. Your account manager completes this with you.`
        : "Your account manager will set up your branded sales profile.",
    },
    {
      done: (profile?._count.catalogueAssignments ?? 0) > 0,
      title: "Products assigned to your catalogue",
      detail: `${profile?._count.catalogueAssignments ?? 0} approved product${profile?._count.catalogueAssignments === 1 ? "" : "s"}.`,
      href: "/account/partner/requests/new",
      action: "Request products",
    },
    {
      done: (profile?._count.showcases ?? 0) > 0,
      title: "First showcase published",
      detail: `${profile?._count.showcases ?? 0} live showcase${profile?._count.showcases === 1 ? "" : "s"}.`,
      href: readiness.ready ? "/account/partner/showcases/new" : undefined,
      action: "Create showcase",
    },
  ];

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-sky-700">Partner workspace</p>
          <h1 className="mt-2 text-3xl font-black">{profile?.displayName ?? partner.partnershipType.name}</h1>
          <p className="mt-1 text-sm text-slate-600">
            {partner.partnerNumber} · {label(partner.status)}
            {partner.reviewDate ? ` · next review ${partner.reviewDate.toLocaleDateString("en-ZA")}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {storefrontLive && profile ? (
            <a
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-sky-200 bg-white px-4 text-sm font-bold text-sky-800 hover:bg-sky-50"
              href={`/p/${encodeURIComponent(profile.publicSlug)}`}
              rel="noreferrer"
              target="_blank"
            >
              <Store className="size-4" /> View my storefront <ExternalLink className="size-3.5" />
            </a>
          ) : null}
          <Link className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-sky-700 px-4 text-sm font-bold text-white hover:bg-sky-800" href="/account/partner/requests/new">
            <PackageSearch className="size-4" /> Request products
          </Link>
        </div>
      </div>

      {query.notice === "sales-unavailable" || (!readiness.ready && readiness.blockers.length) ? (
        <section className={`mt-6 rounded-xl border p-4 text-sm ${query.notice ? "border-amber-300 bg-amber-50 text-amber-950" : "border-slate-200 bg-white text-slate-700"}`} role={query.notice ? "alert" : undefined}>
          <strong>{query.notice ? "Your sales tools are not available yet." : "Before you can start selling:"}</strong>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {readiness.blockers.map((blocker) => (
              <li key={blocker}>{blocker}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Tier and growth */}
      <section className="mt-6 grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <div className="rounded-2xl bg-[#071b33] p-6 text-white">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-sky-300">Your partner tier</p>
              <h2 className="mt-2 flex items-center gap-2 text-2xl font-black">
                <BadgeCheck className="size-6 text-sky-300" /> {tier.tier.label}
              </h2>
              <p className="mt-2 max-w-md text-sm leading-6 text-slate-300">{tier.tier.description}</p>
            </div>
            <TrendingUp className="size-8 shrink-0 text-sky-300" />
          </div>
          <dl className="mt-5 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-white/10 p-3">
              <dt className="text-xs text-slate-300">Your margin</dt>
              <dd className="mt-1 text-lg font-black">
                {margin.method === "PERCENTAGE" ? `${margin.value.toDecimalPlaces(2).toString()}%` : formatZar(margin.value.toString())}
              </dd>
              <dd className="text-[11px] text-slate-400">{margin.method === "PERCENTAGE" ? "of each net product sale" : "per approved sale"}</dd>
            </div>
            <div className="rounded-xl bg-white/10 p-3">
              <dt className="text-xs text-slate-300">Product price range</dt>
              <dd className="mt-1 text-lg font-black">{band.max ? `Up to ${formatZar(band.max.toString())}` : "Full catalogue"}</dd>
              <dd className="text-[11px] text-slate-400">recommended per unit</dd>
            </div>
            <div className="rounded-xl bg-white/10 p-3">
              <dt className="text-xs text-slate-300">Monthly sales</dt>
              <dd className="mt-1 text-lg font-black">{formatZar(tier.monthlyAverage.toString())}</dd>
              <dd className="text-[11px] text-slate-400">average, last {tier.windowDays} days</dd>
            </div>
          </dl>
          {tier.next ? (
            <div className="mt-5">
              <div className="flex justify-between text-xs text-slate-300">
                <span>Progress to {tier.next.tier.label}</span>
                <span>{tier.next.progressPercent}%</span>
              </div>
              <div aria-hidden className="mt-2 h-2 overflow-hidden rounded-full bg-white/15">
                <div className="h-full rounded-full bg-sky-400" style={{ width: `${tier.next.progressPercent}%` }} />
              </div>
              <p className="mt-2 text-sm text-slate-200">
                Sell {formatZar(tier.next.remainingMonthly.toString())} more per month on average to unlock{" "}
                {tier.next.tier.commissionPercent}% margin and {tier.next.tier.maxRecommendedUnitPrice ? `products up to ${formatZar(String(tier.next.tier.maxRecommendedUnitPrice))}` : "the full catalogue"}.
              </p>
            </div>
          ) : (
            <p className="mt-5 text-sm text-sky-200">You have reached the top partner tier. Keep it up to retain your margin.</p>
          )}
          {tier.basis === "DECLARED" ? (
            <p className="mt-3 text-xs text-slate-400">Starting tier based on the trading volume you declared. It updates automatically from your paid sales.</p>
          ) : null}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {[
            { icon: ShoppingBag, title: "Open quotation cases", value: String(openCases), href: "/account/partner/sales", note: awaitingReview ? `${awaitingReview} awaiting your review` : "Up to date" },
            { icon: LayoutGrid, title: "Live showcases", value: String(profile?._count.showcases ?? 0), href: "/account/partner/showcases", note: `${profile?._count.catalogueAssignments ?? 0} approved products` },
            { icon: Wallet, title: "Commission pending", value: formatZar(pendingCommission.toString()), href: "/account/partner/orders", note: `${formatZar(payableCommission.toString())} payable` },
            { icon: Receipt, title: "Commission paid", value: formatZar(paidCommission.toString()), href: "/account/partner/payouts", note: "Payout statements" },
          ].map((card) =>
            readiness.ready ? (
              <Link className="rounded-2xl border border-slate-200 bg-white p-4 hover:border-sky-300 hover:shadow-sm" href={card.href} key={card.title}>
                <card.icon className="size-5 text-sky-700" />
                <p className="mt-3 text-xs font-bold uppercase text-slate-500">{card.title}</p>
                <p className="mt-1 text-xl font-black text-slate-950">{card.value}</p>
                <p className={`mt-1 text-xs ${card.note.includes("awaiting") ? "font-bold text-amber-700" : "text-slate-500"}`}>{card.note}</p>
              </Link>
            ) : (
              <div className="rounded-2xl border border-slate-200 bg-white p-4 opacity-70" key={card.title}>
                <card.icon className="size-5 text-slate-400" />
                <p className="mt-3 text-xs font-bold uppercase text-slate-500">{card.title}</p>
                <p className="mt-1 text-xl font-black text-slate-950">{card.value}</p>
                <p className="mt-1 text-xs text-slate-500">Available once your sales tools are unlocked</p>
              </div>
            ),
          )}
        </div>
      </section>

      <div className="mt-6 grid gap-5 lg:grid-cols-[1.3fr_1fr]">
        <div className="space-y-5">
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="font-bold">Getting set up</h2>
            <ol className="mt-3 divide-y">
              {checklist.map((step) => (
                <li className="flex items-start gap-3 py-3" key={step.title}>
                  {step.done ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" /> : <Circle className="mt-0.5 size-5 shrink-0 text-slate-300" />}
                  <div className="min-w-0 flex-1">
                    <p className={`font-semibold ${step.done ? "text-slate-900" : "text-slate-700"}`}>{step.title}</p>
                    <p className="text-sm text-slate-500">{step.detail}</p>
                  </div>
                  {!step.done && step.href ? (
                    <Link className="shrink-0 text-sm font-bold text-sky-700 underline" href={step.href}>
                      {step.action}
                    </Link>
                  ) : null}
                </li>
              ))}
            </ol>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-bold">Recommended for your tier</h2>
              <span className="text-xs text-slate-500">{band.max ? `Up to ${formatZar(band.max.toString())} per unit` : "Full catalogue"}</span>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              In-stock products priced for your market. Request any of them and Innozanzi will add it to your catalogue.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {recommendations.map((product) => (
                <article className="flex gap-3 rounded-xl border border-slate-200 p-3" key={product.id}>
                  <div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-lg bg-slate-50">
                    {product.image ? (
                      // eslint-disable-next-line @next/next/no-img-element -- Catalogue images come from the configured product storage.
                      <img alt="" className="h-full w-full object-contain" loading="lazy" src={product.image} />
                    ) : (
                      <PackageSearch className="size-6 text-slate-300" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-sm font-semibold text-slate-900">{product.name}</p>
                    <p className="text-xs text-slate-500">
                      {product.category} · retail {formatZar(product.price)}
                      {product.matchesInterest ? " · matches your focus" : ""}
                    </p>
                    <Link
                      className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-sky-700 underline"
                      href={`/account/partner/requests/new?type=ECOMMERCE_SOURCING&sku=${encodeURIComponent(product.sku)}&title=${encodeURIComponent(product.name)}`}
                    >
                      Request this product <ArrowRight className="size-3" />
                    </Link>
                  </div>
                </article>
              ))}
              {!recommendations.length ? <p className="text-sm text-slate-500 sm:col-span-2">No in-stock products match your tier right now. Check back soon.</p> : null}
            </div>
          </section>
        </div>

        <aside className="space-y-5">
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="font-bold">Quick links</h2>
            <nav className="mt-3 grid gap-1 text-sm">
              {[
                { href: "/account/partner/sales", label: "Quotation cases", icon: ShoppingBag, locked: !readiness.ready },
                { href: "/account/partner/showcases", label: "Showcases", icon: LayoutGrid, locked: !readiness.ready },
                { href: "/account/partner/orders", label: "Orders & commission", icon: Wallet, locked: !readiness.ready },
                { href: "/account/partner/payouts", label: "Payout statements", icon: Receipt, locked: !readiness.ready },
                { href: "/account/partner/requests", label: "Product requests", icon: PackageSearch, locked: false },
                { href: "/account/partner/agreement", label: "Partnership agreement", icon: FileSignature, locked: !partner.agreement },
              ].map((item) =>
                item.locked ? (
                  <span className="flex items-center gap-2 rounded-lg px-3 py-2 text-slate-400" key={item.href}>
                    <item.icon className="size-4" /> {item.label}
                  </span>
                ) : (
                  <Link className="flex items-center gap-2 rounded-lg px-3 py-2 font-semibold text-slate-700 hover:bg-sky-50 hover:text-sky-800" href={item.href} key={item.href}>
                    <item.icon className="size-4" /> {item.label}
                  </Link>
                ),
              )}
            </nav>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex justify-between">
              <h2 className="font-bold">Product requests</h2>
              <Link className="text-sm font-semibold text-sky-700" href="/account/partner/requests">
                View all
              </Link>
            </div>
            <p className="mt-1 text-xs text-slate-500">{openRequests} open</p>
            <div className="mt-2 divide-y">
              {partner.requests.map((request) => (
                <Link className="flex justify-between gap-4 py-3 hover:text-sky-700" href={`/account/partner/requests/${request.id}`} key={request.id}>
                  <span className="min-w-0">
                    <strong className="text-sm">{request.requestNumber}</strong>
                    <span className="block truncate text-xs text-slate-500">{request.title}</span>
                  </span>
                  <span className="shrink-0 text-xs font-bold">{label(request.status)}</span>
                </Link>
              ))}
              {!partner.requests.length ? <p className="py-6 text-center text-sm text-slate-500">No product requests yet.</p> : null}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="font-bold">Benefits and terms</h2>
            <div className="mt-3 space-y-3 text-sm">
              {partner.benefits.map((benefit) => (
                <div key={benefit.id}>
                  <strong>{benefit.name}</strong>
                  <p className="text-slate-600">{benefit.description}</p>
                </div>
              ))}
              {partner.commercialTerms.map((term) => (
                <div className="border-t pt-3" key={term.id}>
                  <strong>{term.title}</strong>
                  <p className="text-slate-600">{term.value}</p>
                </div>
              ))}
              {!partner.benefits.length && !partner.commercialTerms.length ? <p className="text-slate-500">Terms will appear when assigned by Innozanzi.</p> : null}
            </div>
          </section>

          <section className="rounded-2xl bg-slate-900 p-5 text-white">
            <h2 className="font-bold">Account manager</h2>
            <p className="mt-2 text-sm text-slate-300">{partner.accountManager?.name ?? "Being assigned"}</p>
            {partner.accountManager ? (
              <a className="mt-2 block text-sm text-sky-300 underline" href={`mailto:${partner.accountManager.email}`}>
                {partner.accountManager.email}
              </a>
            ) : null}
          </section>
        </aside>
      </div>
    </main>
  );
}
