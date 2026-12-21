import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { FlashNotice } from "@/components/ui/flash-notice";
import { requirePartnerSalesContext } from "@/domain/partner-sales/access";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const statusTone: Record<string, string> = {
  ACTIVE: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  DRAFT: "bg-amber-50 text-amber-800 ring-amber-200",
  EXPIRED: "bg-slate-100 text-slate-600 ring-slate-200",
  REVOKED: "bg-rose-50 text-rose-700 ring-rose-200",
};

export default async function PartnerShowcasesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; message?: string }>;
}) {
  const { partnership } = await requirePartnerSalesContext();
  const query = await searchParams;
  const [profile, showcases] = await Promise.all([
    prisma.partnerSalesProfile.findUnique({
      where: { partnershipId: partnership.id },
      select: { publicSlug: true, status: true, publicCatalogueEnabled: true },
    }),
    prisma.partnerShowcase.findMany({
      where: { profile: { partnershipId: partnership.id } },
      select: {
        id: true,
        publicId: true,
        title: true,
        status: true,
        visibility: true,
        expiresAt: true,
        revokedAt: true,
        createdAt: true,
        _count: { select: { items: true, quoteCases: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
  ]);
  const now = new Date();
  const storefrontReady = profile?.status === "ACTIVE" && profile.publicCatalogueEnabled;

  return (
    <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <Link className="text-sm font-semibold text-sky-700 underline" href="/account/partner">
        Back to partner workspace
      </Link>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-black uppercase tracking-[.18em] text-sky-700">Partner sales</p>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950">Showcases</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
            Curate approved catalogue items into a shareable page. Clients choose quantities and request a quotation
            directly from the link; every request appears in your quotation cases.
          </p>
        </div>
        <Link
          className="inline-flex min-h-11 items-center rounded-xl bg-sky-700 px-5 text-sm font-black text-white hover:bg-sky-800"
          href="/account/partner/showcases/new"
        >
          New showcase
        </Link>
      </div>

      <FlashNotice
        className="mt-6"
        message={query.message}
        status={query.status}
        successes={{
          created: "Showcase saved as a draft. Publish it when you are ready to share the link.",
          published: "Showcase published. Copy the link below and share it with your clients.",
          revoked: "Showcase link revoked. Clients can no longer open it.",
        }}
      />

      {!storefrontReady ? (
        <p className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Your public storefront is not live yet, so showcase links will not open for clients. Innozanzi activates it
          after approving your sales profile.
        </p>
      ) : null}

      <section className="mt-6 grid gap-3">
        {showcases.map((showcase) => {
          const expired = Boolean(showcase.expiresAt && showcase.expiresAt <= now);
          const status = expired && showcase.status === "ACTIVE" ? "EXPIRED" : showcase.status;
          const link = profile ? `/p/${encodeURIComponent(profile.publicSlug)}/s/${encodeURIComponent(showcase.publicId)}` : null;
          const canPublish = showcase.status === "DRAFT" && !expired && showcase.visibility === "PUBLIC";
          const canRevoke = showcase.status === "ACTIVE" || showcase.status === "DRAFT";
          return (
            <article
              className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:grid-cols-[minmax(0,1fr)_auto] md:items-center"
              key={showcase.id}
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-black text-slate-950">{showcase.title}</h2>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-bold ring-1 ${statusTone[status] ?? statusTone.DRAFT}`}>
                    {status.charAt(0) + status.slice(1).toLowerCase()}
                  </span>
                </div>
                <p className="mt-1 text-sm text-slate-600">
                  {showcase._count.items} item{showcase._count.items === 1 ? "" : "s"} · {showcase._count.quoteCases} enquir
                  {showcase._count.quoteCases === 1 ? "y" : "ies"} ·{" "}
                  {showcase.expiresAt ? `expires ${showcase.expiresAt.toLocaleDateString("en-ZA")}` : "no expiry"}
                </p>
                {status === "ACTIVE" && link && showcase.visibility === "PUBLIC" ? (
                  <a
                    className="mt-2 inline-flex max-w-full items-center gap-1 break-all text-sm font-semibold text-sky-700 underline"
                    href={link}
                    rel="noreferrer"
                    target="_blank"
                  >
                    {link} <ExternalLink className="size-3.5 shrink-0" />
                  </a>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {canPublish ? (
                  <form action={`/api/partner-sales/showcases/${showcase.id}`} method="post">
                    <input name="action" type="hidden" value="activate" />
                    <button className="min-h-10 rounded-lg bg-emerald-700 px-4 text-sm font-bold text-white hover:bg-emerald-800">
                      Publish
                    </button>
                  </form>
                ) : null}
                {canRevoke ? (
                  <form action={`/api/partner-sales/showcases/${showcase.id}`} method="post">
                    <input name="action" type="hidden" value="revoke" />
                    <button className="min-h-10 rounded-lg border border-rose-200 px-4 text-sm font-bold text-rose-700 hover:bg-rose-50">
                      {showcase.status === "DRAFT" ? "Discard" : "Revoke link"}
                    </button>
                  </form>
                ) : null}
              </div>
            </article>
          );
        })}
        {!showcases.length ? (
          <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-12 text-center text-sm text-slate-500">
            No showcases yet. Create one from your approved catalogue items.
          </p>
        ) : null}
      </section>
    </main>
  );
}
