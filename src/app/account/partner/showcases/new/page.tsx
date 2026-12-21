import Link from "next/link";
import { FlashNotice } from "@/components/ui/flash-notice";
import { requirePartnerSalesContext } from "@/domain/partner-sales/access";
import { catalogueSnapshotTitle } from "@/domain/partner-sales/showcases";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function NewPartnerShowcasePage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; message?: string }>;
}) {
  const { partnership } = await requirePartnerSalesContext();
  const query = await searchParams;
  const now = new Date();
  const profile = await prisma.partnerSalesProfile.findUnique({
    where: { partnershipId: partnership.id },
    select: { id: true, displayName: true, publicSlug: true, status: true },
  });
  const assignments = profile
    ? await prisma.partnerCatalogueAssignment.findMany({
        where: {
          profileId: profile.id,
          status: "ACTIVE",
          AND: [
            { OR: [{ visibleFrom: null }, { visibleFrom: { lte: now } }] },
            { OR: [{ visibleUntil: null }, { visibleUntil: { gt: now } }] },
          ],
        },
        select: { id: true, sourceType: true, sourceId: true, presentationTitle: true, presentationCopy: true, sourceSnapshot: true },
        orderBy: { createdAt: "asc" },
        take: 100,
      })
    : [];
  // Legacy assignments may lack a presentation title: show the product name instead.
  const productNames = new Map(
    (
      await prisma.product.findMany({
        where: { id: { in: assignments.filter((a) => !a.presentationTitle && a.sourceType === "PRODUCT").map((a) => a.sourceId) } },
        select: { id: true, name: true },
      })
    ).map((product) => [product.id, product.name]),
  );
  const profileActive = profile?.status === "ACTIVE";

  return (
    <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8">
      <Link className="text-sm font-semibold text-sky-700 underline" href="/account/partner/showcases">
        Back to showcases
      </Link>
      <h1 className="mt-5 text-3xl font-black tracking-tight text-slate-950">New showcase</h1>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        Choose from catalogue items approved by Innozanzi. Clients select quantities on the showcase page; Innozanzi
        prices the request and you review it before it is sent.
      </p>
      <FlashNotice className="mt-5" message={query.message} status={query.status} successes={{}} />
      {!profileActive ? (
        <p className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Your sales profile is not active yet. Innozanzi must approve it before you can publish showcases.
        </p>
      ) : null}
      <form
        action="/api/partner-sales/showcases"
        className="mt-7 grid gap-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        method="post"
      >
        <input name="partnershipId" type="hidden" value={partnership.id} />
        <input name="profileId" type="hidden" value={profile?.id ?? ""} />
        <label className="grid gap-1 text-sm font-bold text-slate-800">
          Showcase title
          <input className="min-h-11 rounded-lg border border-slate-300 px-3 font-normal" maxLength={180} name="title" placeholder="e.g. Office laptops for small teams" required />
        </label>
        <label className="grid gap-1 text-sm font-bold text-slate-800">
          Introduction <span className="font-normal text-slate-500">(optional, plain text)</span>
          <textarea className="min-h-28 rounded-lg border border-slate-300 px-3 py-2 font-normal" maxLength={1200} name="introduction" />
        </label>
        <fieldset className="grid gap-3">
          <legend className="text-sm font-bold text-slate-800">Approved catalogue items</legend>
          {assignments.map((assignment) => (
            <label className="flex cursor-pointer gap-3 rounded-lg border border-slate-200 p-3 text-sm hover:border-sky-300" key={assignment.id}>
              <input className="mt-1" name="assignmentIds" type="checkbox" value={assignment.id} />
              <span>
                <span className="font-bold">
                  {assignment.presentationTitle ??
                    productNames.get(assignment.sourceId) ??
                    catalogueSnapshotTitle(assignment.sourceSnapshot) ??
                    "Approved catalogue item"}
                </span>
                {assignment.presentationCopy ? <span className="mt-1 block text-slate-600">{assignment.presentationCopy}</span> : null}
              </span>
            </label>
          ))}
          {!assignments.length ? (
            <p className="rounded-lg border border-dashed border-slate-300 p-4 text-sm text-slate-500">
              No approved items are currently available. Ask your account manager to assign products, or request a
              product from the <Link className="font-semibold text-sky-700 underline" href="/account/partner/requests/new">sourcing request</Link> page.
            </p>
          ) : null}
        </fieldset>
        <label className="flex items-center gap-3 text-sm font-semibold text-slate-800">
          <input defaultChecked name="publish" type="checkbox" /> Publish immediately so the link can be shared
        </label>
        <div className="flex flex-wrap gap-3">
          <button
            className="min-h-11 rounded-xl bg-sky-700 px-5 text-sm font-black text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!profileActive || !assignments.length}
          >
            Save showcase
          </button>
          <Link className="inline-flex min-h-11 items-center rounded-xl border border-slate-300 px-5 text-sm font-bold text-slate-700" href="/account/partner/showcases">
            Cancel
          </Link>
        </div>
      </form>
    </main>
  );
}
