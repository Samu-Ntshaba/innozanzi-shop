import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/domain/auth/session";
import Link from "next/link";
import { respondToPartnerOffer } from "@/domain/partnerships/requests";
import { FlashNotice } from "@/components/ui/flash-notice";
import { formatZar } from "@/lib/money";

const offerStatusLabel: Record<string, string> = {
  ACCEPTED: "Accepted — converted to a quotation",
  DECLINED: "Declined",
  WITHDRAWN: "Replaced or amendment requested",
  EXPIRED: "Expired",
  DRAFT: "Draft",
};

export default async function RequestDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ status?: string; message?: string; submitted?: string }>;
}) {
  const ctx = await requireUser();
  const query = await searchParams;
  const now = new Date();
  const request = await prisma.partnerRequest.findFirst({
    where: { id: (await params).id, partnership: { userId: ctx.user.id } },
    include: {
      items: true,
      offers: { include: { items: true }, orderBy: { createdAt: "desc" } },
      activities: { orderBy: { createdAt: "asc" } },
      messages: { where: { isInternal: false }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!request) notFound();
  return (
    <main className="mx-auto max-w-5xl px-4 py-10">
      <Link className="text-sm font-semibold text-sky-700 underline" href="/account/partner/requests">
        Back to product requests
      </Link>
      <FlashNotice
        className="mt-4"
        message={query.message}
        status={query.submitted ? "submitted" : query.status}
        successes={{
          submitted: "Request submitted. Your account manager will respond with availability and an offer.",
          declined: "Offer declined.",
          amendment: "Amendment requested. Innozanzi will send updated terms.",
        }}
      />
      <p className="mt-4 text-xs font-bold uppercase text-sky-700">Partner request</p>
      <h1 className="mt-2 text-3xl font-black">{request.requestNumber}</h1>
      <p className="mt-2 text-slate-600">
        {request.title} · {request.status.replaceAll("_", " ").toLowerCase()}
      </p>
      <section className="mt-6 rounded-xl border bg-white p-5">
        <h2 className="font-bold">Requirements</h2>
        <p className="mt-3 whitespace-pre-wrap text-sm leading-6">{request.description}</p>
        {request.adminResponse ? (
          <p className="mt-4 rounded-lg bg-sky-50 p-4 text-sm">
            <strong>Innozanzi response:</strong>
            <br />
            {request.adminResponse}
          </p>
        ) : null}
      </section>
      {request.offers.map((o) => (
        <section className="mt-5 rounded-xl border border-sky-200 bg-white p-5" key={o.id}>
          <div className="flex justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase text-sky-700">Commercial offer</p>
              <h2 className="text-xl font-bold">{o.offerNumber}</h2>
            </div>
            <div className="text-right">
              <p className="text-xl font-black">
                {formatZar(o.grandTotal.toString())}
              </p>
              <p className="text-xs">Valid until {o.validUntil.toLocaleDateString("en-ZA")}</p>
            </div>
          </div>
          <div className="mt-4 divide-y rounded border">
            {o.items.map((i) => (
              <div className="flex justify-between p-3 text-sm" key={i.id}>
                <span>
                  {i.productName} × {i.quantity}
                  {i.isAlternative ? " (alternative)" : ""}
                </span>
                <strong>
                  {formatZar(i.lineTotal.toString())}
                  <span className="block text-right text-xs font-normal text-slate-500">{formatZar(i.unitPrice.toString())} each</span>
                </strong>
              </div>
            ))}
          </div>
          <p className="mt-4 text-sm">
            <strong>Availability:</strong> {o.availability ?? "To be confirmed"}
            <br />
            <strong>Lead time:</strong> {o.leadTime ?? "To be confirmed"}
            <br />
            <strong>Terms:</strong> {o.commercialTerms}
          </p>
          {o.status === "SENT" && o.validUntil < now ? (
            <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm font-semibold text-amber-900">
              This offer expired on {o.validUntil.toLocaleDateString("en-ZA")}. Use the request amendment option on a new offer, or contact your account manager.
            </p>
          ) : o.status === "SENT" ? (
            <form action={respondToPartnerOffer} className="mt-4">
              <input type="hidden" name="id" value={o.id} />
              <textarea
                className="min-h-20 w-full rounded-lg border p-3"
                name="response"
                placeholder="Optional response or amendment details"
              />
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  className="bg-emerald-700 px-4 py-2 text-sm font-bold text-white"
                  name="decision"
                  value="ACCEPTED"
                >
                  Accept and create quotation
                </button>
                <button
                  className="border border-amber-400 px-4 py-2 text-sm font-bold"
                  name="decision"
                  value="CHANGES_REQUESTED"
                >
                  Request amendment
                </button>
                <button
                  className="border border-red-300 px-4 py-2 text-sm font-bold text-red-700"
                  name="decision"
                  value="DECLINED"
                >
                  Decline
                </button>
              </div>
            </form>
          ) : (
            <p className="mt-4 text-sm font-bold">Status: {offerStatusLabel[o.status] ?? o.status}</p>
          )}
        </section>
      ))}
      <section className="mt-5 rounded-xl border bg-white p-5">
        <h2 className="font-bold">Activity</h2>
        <div className="mt-3 space-y-3">
          {request.activities.map((a) => (
            <div className="border-l-2 border-sky-500 pl-3" key={a.id}>
              <p className="text-sm font-semibold">{a.action.replaceAll("_", " ")}</p>
              {a.publicNote ? <p className="text-sm text-slate-600">{a.publicNote}</p> : null}
              <p className="text-xs text-slate-400">{a.createdAt.toLocaleString("en-ZA")}</p>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
