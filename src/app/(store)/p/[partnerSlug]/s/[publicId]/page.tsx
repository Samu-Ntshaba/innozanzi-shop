import Link from "next/link";
import { notFound } from "next/navigation";
import { PartnerEnquiryForm } from "@/components/store/partner-enquiry-form";
import { resolveShowcase } from "@/domain/partner-sales/showcases";

export const dynamic = "force-dynamic";

export default async function PublicPartnerShowcasePage({
  params,
  searchParams,
}: {
  params: Promise<{ partnerSlug: string; publicId: string }>;
  searchParams: Promise<{ accessToken?: string; submitted?: string; status?: string; message?: string }>;
}) {
  const { partnerSlug, publicId } = await params;
  const query = await searchParams;
  const showcase = await resolveShowcase(publicId, query.accessToken);
  if (!showcase || showcase.profile.publicSlug !== partnerSlug) notFound();

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-5xl">
        <Link className="text-sm font-semibold text-sky-700 underline" href={`/p/${encodeURIComponent(partnerSlug)}`}>Back to {showcase.profile.displayName}</Link>
        <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
          <p className="text-xs font-black uppercase tracking-[.18em] text-sky-700">{showcase.profile.displayName}</p>
          <h1 className="mt-3 text-4xl font-black tracking-tight text-slate-950">{showcase.title}</h1>
          {showcase.introduction ? <p className="mt-4 max-w-3xl whitespace-pre-wrap text-base leading-7 text-slate-600">{showcase.introduction}</p> : null}
          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            {showcase.items.map((item) => <article className="rounded-xl border border-slate-200 p-5" key={item.id}><h2 className="text-lg font-black text-slate-950">{item.title}</h2>{item.presentationCopy ? <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-600">{item.presentationCopy}</p> : null}</article>)}
          </div>
          <div className="mt-10 scroll-mt-28" id="request-quotation">
            <PartnerEnquiryForm
              accessToken={query.accessToken}
              items={showcase.items.filter((item) => item.id).map((item) => ({ id: item.id!, title: item.title ?? "Catalogue item" }))}
              message={query.message}
              partnerName={showcase.profile.displayName ?? "The partner team"}
              partnerSlug={partnerSlug}
              publicId={publicId}
              status={query.status}
              submitted={query.submitted === "1"}
            />
          </div>
        </section>
        <p className="mt-5 text-sm leading-6 text-slate-600">Innozanzi is the merchant of record. Quotations, tax documents, payment collection, fulfilment, and order communication are managed by Innozanzi.</p>
      </div>
    </main>
  );
}
