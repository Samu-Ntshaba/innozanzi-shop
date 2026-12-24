import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2, FileSignature, Hourglass, Package, Receipt } from "lucide-react";
import { PartnerPackageCard } from "@/components/account/partner-package-card";
import { requireUser } from "@/domain/auth/session";
import { PACKAGE_TIER_LABELS } from "@/domain/partner-packages/pricing";
import { listPricedPackages, partnerPackageAccess } from "@/domain/partner-packages/service";
import { formatZar } from "@/lib/money";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const label = (value: string) => value.replaceAll("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

export default async function PartnerWorkspace() {
  const ctx = await requireUser();
  const partnerships = await prisma.partnership.findMany({
    where: { userId: ctx.user.id },
    include: {
      accountManager: { select: { name: true, email: true } },
      sourceApplication: { select: { tradingName: true, registeredBusinessName: true } },
      agreement: { select: { agreementNumber: true, status: true } },
      salesProfile: { select: { status: true, publicSlug: true, publicCatalogueEnabled: true } },
      packageOrders: {
        orderBy: { createdAt: "desc" },
        take: 5,
        include: { package: { select: { name: true } }, quotation: { select: { quotationNumber: true, status: true, convertedOrderId: true } } },
      },
    },
    orderBy: { createdAt: "desc" },
  });
  if (!partnerships.length) redirect("/account/partnership");
  const partner =
    partnerships.find((item) => item.status === "APPROVED") ??
    partnerships.find((item) => item.status === "CONDITIONALLY_APPROVED") ??
    partnerships[0];

  const contact = partner.accountManager ? (
    <a className="font-semibold text-sky-700 underline" href={`mailto:${partner.accountManager.email}`}>
      {partner.accountManager.name ?? partner.accountManager.email}
    </a>
  ) : (
    <Link className="font-semibold text-sky-700 underline" href="/account/support">
      Innozanzi support
    </Link>
  );

  if (!["APPROVED", "CONDITIONALLY_APPROVED"].includes(partner.status)) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-10">
        <p className="text-xs font-bold uppercase tracking-wider text-sky-700">Partner workspace</p>
        <h1 className="mt-2 text-3xl font-black">Your partnership is {label(partner.status).toLowerCase()}</h1>
        <p className="mt-3 text-slate-600">
          Partner reference {partner.partnerNumber}. Your order history remains on record. Contact {contact} to discuss reinstatement.
        </p>
      </main>
    );
  }

  const access = await partnerPackageAccess(ctx.user.id);
  const tier = access.state === "NONE" ? null : access.tier;
  const packages = access.state === "OPEN" ? await listPricedPackages({ tier: access.tier, statuses: ["ACTIVE"] }) : [];
  const business = partner.sourceApplication.tradingName ?? partner.sourceApplication.registeredBusinessName;
  const storefront = partner.salesProfile?.status === "ACTIVE" && partner.salesProfile.publicCatalogueEnabled ? `/p/${partner.salesProfile.publicSlug}` : null;

  return (
    <main className="mx-auto max-w-6xl px-4 py-10">
      <p className="text-xs font-bold uppercase tracking-wider text-sky-700">Partner workspace</p>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-black">Hi {ctx.user.name?.split(" ")[0] ?? "partner"}</h1>
        {tier ? <span className="rounded-full bg-sky-100 px-3 py-1 text-sm font-bold text-sky-900">{PACKAGE_TIER_LABELS[tier]} partner</span> : null}
      </div>
      <p className="text-slate-600">
        {business ? `${business} · ` : ""}
        {partner.partnerNumber}
      </p>

      {access.state === "SIGN" ? (
        <section className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-sky-200 bg-sky-50 p-6">
          <div className="flex gap-4">
            <FileSignature className="size-8 shrink-0 text-sky-700" />
            <div>
              <h2 className="text-xl font-black">Step 1: sign your partner agreement</h2>
              <p className="text-slate-700">Read it and sign on screen with your finger or mouse. It takes two minutes.</p>
            </div>
          </div>
          <Link className="rounded-lg bg-[#071b33] px-6 py-3 font-bold text-white" href="/account/partner/agreement">
            Sign agreement
          </Link>
        </section>
      ) : access.state === "AWAITING_ACCEPTANCE" ? (
        <section className="mt-6 flex gap-4 rounded-2xl border border-sky-200 bg-sky-50 p-6">
          <Hourglass className="size-8 shrink-0 text-sky-700" />
          <div>
            <h2 className="text-xl font-black">Thanks for signing</h2>
            <p className="text-slate-700">Innozanzi will accept your agreement shortly. Your packages open straight away and we will email you.</p>
          </div>
        </section>
      ) : access.state === "INACTIVE" ? (
        <section className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-900">
          <h2 className="text-xl font-black">Your packages are paused</h2>
          <p>{access.reason}</p>
        </section>
      ) : access.state === "OPEN" ? (
        <section className="mt-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-xl font-black">
              <CheckCircle2 className="size-6 text-emerald-600" /> Your packages are open
            </h2>
            <Link className="font-semibold text-sky-700" href="/account/partner/packages">
              See all packages →
            </Link>
          </div>
          {packages.length ? (
            <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {packages.slice(0, 3).map((entry) => (
                <PartnerPackageCard entry={entry} key={entry.pkg.id} />
              ))}
            </div>
          ) : (
            <p className="mt-4 rounded-xl border bg-white p-6 text-slate-600">Your packages are being prepared. We will email you when they are ready.</p>
          )}
        </section>
      ) : null}

      <div className="mt-8 grid gap-4 lg:grid-cols-[1.4fr_.6fr]">
        <section className="rounded-xl border bg-white p-5">
          <h2 className="flex items-center gap-2 font-bold">
            <Receipt className="size-5" /> Your orders
          </h2>
          {partner.packageOrders.length ? (
            <ul className="mt-3 divide-y text-sm">
              {partner.packageOrders.map((order) => (
                <li className="flex flex-wrap items-center justify-between gap-2 py-3" key={order.id}>
                  <span>
                    <span className="font-semibold">
                      {order.quantity} × {order.package.name}
                    </span>
                    <span className="block text-xs text-slate-500">
                      {order.createdAt.toLocaleDateString("en-ZA")} · {formatZar(order.partnerTotal.toString())} · sell for {formatZar(order.sellingTotal.toString())}
                    </span>
                  </span>
                  {order.quotation.status === "ACCEPTED" && !order.quotation.convertedOrderId ? (
                    <Link className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white" href="/account/quotations">
                      Pay now
                    </Link>
                  ) : (
                    <Link className="text-xs font-semibold text-sky-700" href="/account/orders">
                      {label(order.quotation.status)} →
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 flex items-center gap-2 text-sm text-slate-500">
              <Package className="size-4" /> No orders yet.
            </p>
          )}
        </section>
        <aside className="space-y-4">
          <section className="rounded-xl border bg-white p-5 text-sm">
            <h2 className="font-bold">Need help?</h2>
            <p className="mt-1 text-slate-600">Your contact: {contact}</p>
          </section>
          <section className="rounded-xl border bg-white p-5 text-sm">
            <h2 className="font-bold">Your agreement</h2>
            <p className="mt-1 text-slate-600">{partner.agreement ? label(partner.agreement.status) : "Being prepared"}</p>
            <Link className="mt-2 inline-block font-semibold text-sky-700 underline" href="/account/partner/agreement">
              Open agreement
            </Link>
          </section>
          {storefront ? (
            <section className="rounded-xl border bg-white p-5 text-sm">
              <h2 className="font-bold">Your storefront</h2>
              <a className="mt-1 inline-block font-semibold text-sky-700 underline" href={storefront} rel="noreferrer" target="_blank">
                {storefront} ↗
              </a>
            </section>
          ) : null}
        </aside>
      </div>
    </main>
  );
}
