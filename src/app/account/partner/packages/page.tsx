import Link from "next/link";
import { redirect } from "next/navigation";
import { PartnerPackageCard } from "@/components/account/partner-package-card";
import { FlashNotice } from "@/components/ui/flash-notice";
import { requireUser } from "@/domain/auth/session";
import { PACKAGE_TIER_LABELS, type PackageTier } from "@/domain/partner-packages/pricing";
import { listPricedPackages, partnerPackageAccess } from "@/domain/partner-packages/service";

export const dynamic = "force-dynamic";

export default async function PartnerPackages({ searchParams }: { searchParams: Promise<{ status?: string; message?: string }> }) {
  const ctx = await requireUser();
  const query = await searchParams;
  const access = await partnerPackageAccess(ctx.user.id);
  if (access.state === "NONE") redirect("/account/partnership");

  return (
    <main className="mx-auto max-w-6xl px-4 py-10">
      <Link className="text-sm font-semibold text-sky-700" href="/account/partner">
        ← Partner workspace
      </Link>
      <h1 className="mt-3 text-3xl font-black">Your packages</h1>
      <p className="mt-1 text-slate-600">
        {PACKAGE_TIER_LABELS[access.tier]} packages. Order a package, pay online, and sell it at the price shown. Delivery is included.
      </p>
      <FlashNotice className="mt-4" message={query.message} status={query.status} successes={{}} />

      {access.state === "SIGN" ? (
        <section className="mt-6 rounded-xl border border-sky-200 bg-sky-50 p-6">
          <h2 className="text-lg font-bold">Sign your agreement to open your packages</h2>
          <Link className="mt-3 inline-block rounded-lg bg-[#071b33] px-5 py-3 font-bold text-white" href="/account/partner/agreement">
            Sign agreement
          </Link>
        </section>
      ) : access.state === "AWAITING_ACCEPTANCE" ? (
        <p className="mt-6 rounded-xl border border-sky-200 bg-sky-50 p-6 text-sky-900">Thanks for signing. Innozanzi will accept your agreement shortly and your packages will appear here.</p>
      ) : access.state === "INACTIVE" ? (
        <p className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-6 text-amber-900">{access.reason}</p>
      ) : (
        <PackageGrid tier={access.tier} />
      )}

      <section className="mt-10 rounded-xl border bg-white p-5 text-sm text-slate-600">
        <h2 className="font-bold text-slate-900">The rules, in short</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Always sell at the selling price shown: not lower, not higher.</li>
          <li>Represent Innozanzi honestly and protect our name.</li>
          <li>Pass on the manufacturer&apos;s warranty only; don&apos;t promise extras.</li>
        </ul>
        <Link className="mt-2 inline-block font-semibold text-sky-700 underline" href="/account/partner/agreement">
          Read your full agreement
        </Link>
      </section>
    </main>
  );
}

async function PackageGrid({ tier }: { tier: PackageTier }) {
  const packages = await listPricedPackages({ tier, statuses: ["ACTIVE"] });
  if (!packages.length) {
    return <p className="mt-6 rounded-xl border bg-white p-6 text-slate-600">Your packages are being prepared. We will email you when they are ready.</p>;
  }
  return (
    <div className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
      {packages.map((entry) => (
        <PartnerPackageCard entry={entry} key={entry.pkg.id} />
      ))}
    </div>
  );
}
