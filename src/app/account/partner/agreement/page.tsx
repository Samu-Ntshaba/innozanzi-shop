import Link from "next/link";
import { AgreementSignForm } from "@/components/account/agreement-sign-form";
import { FlashNotice } from "@/components/ui/flash-notice";
import { requireUser } from "@/domain/auth/session";
import { signPartnershipAgreementAsPartner } from "@/domain/partnerships/agreement-actions";
import { prisma } from "@/lib/prisma";

function Steps({ current }: { current: 1 | 2 | 3 }) {
  const steps = ["You sign", "Innozanzi accepts", "Your packages open"];
  return (
    <ol className="mt-4 grid grid-cols-3 gap-2 text-xs sm:text-sm">
      {steps.map((label, index) => {
        const step = index + 1;
        const done = step < current;
        const active = step === current;
        return (
          <li className={`rounded-lg border p-3 ${active ? "border-sky-600 bg-sky-50 font-bold text-sky-900" : done ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-200 text-slate-500"}`} key={label}>
            <span className="block text-[11px] uppercase tracking-wide">{done ? "Done" : `Step ${step}`}</span>
            {label}
          </li>
        );
      })}
    </ol>
  );
}

export default async function PartnerAgreement({ searchParams }: { searchParams: Promise<{ status?: string; message?: string }> }) {
  const ctx = await requireUser();
  const query = await searchParams;
  const agreement = await prisma.partnershipAgreement.findFirst({
    where: { partnership: { userId: ctx.user.id } },
    orderBy: { createdAt: "desc" },
    include: {
      versions: { orderBy: { version: "desc" }, take: 1 },
      signatures: { orderBy: { signedAt: "asc" } },
    },
  });
  const version = agreement?.versions[0];

  if (!agreement || !version || agreement.status === "DRAFT") {
    return (
      <main className="mx-auto max-w-3xl px-4 py-10">
        <h1 className="text-3xl font-black">Partner agreement</h1>
        <p className="mt-4 rounded-xl border bg-white p-5 text-slate-700">
          Your agreement is being prepared. We will email you as soon as it is ready to sign.
        </p>
      </main>
    );
  }

  const partnerSigned = agreement.signatures.some((signature) => signature.versionId === version.id && signature.signerRole === "PARTNER");
  const current: 1 | 2 | 3 = agreement.status === "ACTIVE" ? 3 : partnerSigned ? 2 : 1;

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <Link className="text-sm font-semibold text-sky-700" href="/account/partner">
        ← Partner workspace
      </Link>
      <h1 className="mt-3 text-3xl font-black">{version.title}</h1>
      <p className="text-sm text-slate-500">
        {agreement.agreementNumber} · version {version.version}
      </p>
      <Steps current={current} />
      <FlashNotice
        className="mt-4"
        message={query.message}
        status={query.status}
        successes={{ signed: "Thank you, your agreement is signed. We will confirm shortly and your packages will open." }}
      />

      {agreement.status === "ACTIVE" ? (
        <section className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-5">
          <p className="font-bold text-emerald-900">Your agreement is active.</p>
          <div className="mt-3 flex flex-wrap gap-3">
            <Link className="rounded-lg bg-[#071b33] px-5 py-3 font-bold text-white" href="/account/partner/packages">
              View my packages
            </Link>
            {version.pdfContent ? (
              <a className="rounded-lg border bg-white px-5 py-3 font-bold" href={`/api/partnership-agreements/${encodeURIComponent(agreement.agreementNumber)}/pdf`}>
                Download signed PDF
              </a>
            ) : null}
          </div>
        </section>
      ) : partnerSigned ? (
        <p className="mt-5 rounded-xl border border-sky-200 bg-sky-50 p-5 text-sky-900">
          You have signed. Innozanzi will confirm shortly, and your packages will open straight away. We will email you.
        </p>
      ) : null}

      <section className="mt-5 rounded-xl border bg-white">
        <div className="max-h-[28rem] overflow-y-auto p-5 sm:p-8">
          <pre className="whitespace-pre-wrap font-sans text-sm leading-7">{version.body}</pre>
        </div>
      </section>

      {agreement.status === "AWAITING_PARTNER_SIGNATURE" && !partnerSigned ? (
        <section className="mt-5 rounded-xl border border-sky-200 bg-sky-50 p-5">
          <h2 className="text-lg font-bold">Sign the agreement</h2>
          <p className="mb-4 text-sm text-slate-600">Read the agreement above, then type your name and draw your signature.</p>
          <AgreementSignForm action={signPartnershipAgreementAsPartner} agreementId={agreement.id} defaultName={ctx.user.name ?? ""} />
        </section>
      ) : null}
    </main>
  );
}
