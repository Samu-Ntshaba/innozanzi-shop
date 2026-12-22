import Link from "next/link";
import { notFound } from "next/navigation";
import {
  AdminPage,
  Panel,
  StatusBadge,
  buttonClass,
  inputClass,
  secondaryButtonClass,
} from "@/components/admin/admin-ui";
import { FlashNotice } from "@/components/ui/flash-notice";
import { requirePermission } from "@/domain/auth/session";
import {
  approvePartnershipChange,
  createPartnershipChange,
  savePartnershipAgreementDraft,
  sendPartnershipAgreement,
  signPartnershipAgreementInternally,
  uploadOfflineSignedAgreement,
} from "@/domain/partnerships/agreement-actions";
import { STANDARD_AGREEMENT_TITLE, standardAgreementBody } from "@/domain/partnerships/agreement-template";
import { prisma } from "@/lib/prisma";

function oneYearFromToday() {
  const date = new Date();
  date.setFullYear(date.getFullYear() + 1);
  return date.toISOString().slice(0, 10);
}

export default async function AgreementPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ status?: string; message?: string }>;
}) {
  const ctx = await requirePermission("partnership.view");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const row = await prisma.partnership.findUnique({
    where: { id },
    include: {
      owner: true,
      partnershipType: true,
      agreement: {
        include: {
          versions: { orderBy: { version: "desc" } },
          signatures: {
            include: { signer: { select: { name: true, email: true } } },
            orderBy: { signedAt: "asc" },
          },
          changes: {
            include: { offlineSignedDocument: true },
            orderBy: { createdAt: "desc" },
          },
        },
      },
    },
  });
  if (!row) notFound();
  const agreement = row.agreement,
    current = agreement?.versions[0];
  return (
    <AdminPage
      title={`Agreement · ${row.partnerNumber}`}
      description={`${row.owner.name ?? row.owner.email} · ${row.partnershipType.name}`}
      actions={
        <>
          <Link
            className={secondaryButtonClass}
            href={`/admin/partnerships/partners/${row.id}`}
          >
      <FlashNotice
        className="mb-4"
        message={query.message}
        status={query.status}
        successes={{
          sent: "Agreement sent. The partner has been emailed and can sign it in their Partner workspace.",
          draft: "Draft saved. Send it when you are ready.",
          active: "Agreement signed by both sides and now active.",
        }}
      />
            Back to partner
          </Link>
          {agreement ? <StatusBadge value={agreement.status} /> : <StatusBadge value="NOT_SENT" />}
        </>
      }
    >
      <div className="grid gap-4 xl:grid-cols-[1.25fr_.75fr]">
        <div className="space-y-4">
          {!agreement || agreement.status === "DRAFT" || agreement.status === "CANCELLED" ? (
            <Panel
              title="Send the partnership agreement"
              description="The partner signs it in their Partner workspace, then you countersign. Both signatures are needed before they can sell."
            >
              <form action={sendPartnershipAgreement} className="grid gap-4">
                <input type="hidden" name="partnershipId" value={row.id} />
                <label className="max-w-xs text-sm font-semibold">
                  Agreement ends on
                  <input className={`${inputClass} mt-1 w-full`} defaultValue={oneYearFromToday()} name="expiresAt" type="date" />
                  <span className="mt-1 block text-xs font-normal text-slate-500">Leave empty for no end date.</span>
                </label>
                <details className="border border-slate-200 p-3">
                  <summary className="cursor-pointer text-sm font-semibold text-sky-700">Read or edit the wording (optional)</summary>
                  <label className="mt-3 block text-sm font-semibold">
                    Title
                    <input className={`${inputClass} mt-1 w-full`} defaultValue={current?.title ?? STANDARD_AGREEMENT_TITLE} name="title" required />
                  </label>
                  <label className="mt-3 block text-sm font-semibold">
                    Wording
                    <textarea
                      className={`${inputClass} mt-1 min-h-[24rem] w-full font-mono text-sm`}
                      defaultValue={current?.body ?? standardAgreementBody(row.owner.name ?? row.owner.email, row.partnershipType.name)}
                      name="body"
                      required
                    />
                  </label>
                  <button className={`${secondaryButtonClass} mt-3`} formAction={savePartnershipAgreementDraft}>
                    Save as draft only
                  </button>
                </details>
                <div>
                  <button className={buttonClass}>Send agreement to {row.owner.name ?? row.owner.email}</button>
                </div>
              </form>
            </Panel>
          ) : null}
          {agreement?.status === "AWAITING_PARTNER_SIGNATURE" ? (
            <Panel title="Waiting for the partner to sign">
              <p className="text-sm text-slate-700">
                {row.owner.name ?? row.owner.email} has been emailed. They sign under <strong>Account → Partner workspace</strong>. You will be able to countersign here as soon as they have signed.
              </p>
            </Panel>
          ) : null}
          {agreement?.status === "AWAITING_INTERNAL_SIGNATURE" ? (
            <Panel title="Countersign to activate" description="The partner has signed. Your signature activates the agreement and unlocks their sales tools.">
              <form action={signPartnershipAgreementInternally} className="grid gap-3 sm:grid-cols-2">
                <input type="hidden" name="agreementId" value={agreement.id} />
                <label className="text-sm font-semibold">
                  Your full legal name
                  <input className={`${inputClass} mt-1 w-full`} defaultValue={ctx.user.name ?? ""} name="legalName" required />
                </label>
                <label className="text-sm font-semibold">
                  Initials
                  <input className={`${inputClass} mt-1 w-full`} name="initials" required />
                </label>
                <label className="text-sm font-semibold sm:col-span-2">
                  Signature (type your full name)
                  <input className={`${inputClass} mt-1 w-full`} name="signatureText" required />
                </label>
                <label className="flex gap-2 border p-3 text-sm sm:col-span-2">
                  <input name="consent" type="checkbox" required />I am authorised to sign for Innozanzi.
                </label>
                <button className={`${buttonClass} sm:col-span-2`}>Sign and activate agreement</button>
              </form>
            </Panel>
          ) : null}
          {agreement?.status === "ACTIVE" ? (
            <Panel title="Agreement active">
              <p className="text-sm text-slate-700">
                Signed by both sides{agreement.expiresAt ? `, valid until ${agreement.expiresAt.toLocaleDateString("en-ZA")}` : ""}.
              </p>
              <a className="mt-2 inline-block text-sm font-bold text-sky-700 underline" href={`/api/partnership-agreements/${encodeURIComponent(agreement.agreementNumber)}/pdf`}>
                Download signed PDF
              </a>
              <details className="mt-4 border border-slate-200 p-3">
                <summary className="cursor-pointer text-sm font-semibold text-sky-700">Renew or amend the agreement</summary>
                <form action={createPartnershipChange} className="mt-3 grid gap-3">
                  <input type="hidden" name="agreementId" value={agreement.id} />
                  <select className={inputClass} name="type">
                    <option value="RENEWAL">Renewal</option>
                    <option value="AMENDMENT">Amendment</option>
                  </select>
                  <input className={inputClass} name="newExpiryAt" type="date" />
                  <textarea className={`${inputClass} min-h-24`} name="reason" placeholder="Why is it changing?" required />
                  <textarea className={`${inputClass} min-h-[20rem] font-mono text-sm`} defaultValue={current?.body} name="proposedBody" required />
                  <button className={buttonClass}>Submit change</button>
                </form>
              </details>
            </Panel>
          ) : null}
          {agreement?.versions.length ? (
            <Panel title="Versions">
              {agreement.versions.map((version) => (
                <details className="border p-3" key={version.id}>
                  <summary className="cursor-pointer font-bold">
                    Version {version.version} · {version.issuedAt ? "Sent" : "Draft"} · {version.createdAt.toLocaleString("en-ZA")}
                  </summary>
                  <pre className="mt-3 whitespace-pre-wrap text-sm">{version.body}</pre>
                </details>
              ))}
            </Panel>
          ) : null}
        </div>
        <aside className="space-y-4">
          {agreement ? (
            <Panel title="Signatures">
              {agreement.signatures.length ? (
                agreement.signatures.map((signature) => (
                  <div
                    className="mb-3 border-l-2 border-emerald-500 pl-3 text-sm"
                    key={signature.id}
                  >
                    <strong>{signature.signerRole}</strong>
                    <p>
                      {signature.legalName} ({signature.initials})
                    </p>
                    <p className="text-xs text-slate-500">
                      {signature.signedAt.toLocaleString("en-ZA")}
                    </p>
                  </div>
                ))
              ) : (
                <p className="text-sm text-slate-500">
                  No signatures recorded.
                </p>
              )}
            </Panel>
          ) : null}
          {agreement?.changes.map((change) => (
            <Panel title={`${change.type} · ${change.status}`} key={change.id}>
              <p className="text-sm">{change.reason}</p>
              {change.status === "PROPOSED" ? (
                <form action={approvePartnershipChange} className="mt-3">
                  <input type="hidden" name="id" value={change.id} />
                  <button className={buttonClass}>
                    Approve and issue new version
                  </button>
                </form>
              ) : null}
              {["PROPOSED", "AWAITING_SIGNATURES"].includes(change.status) ? (
                <form
                  action={uploadOfflineSignedAgreement}
                  className="mt-4 grid gap-2"
                >
                  <input type="hidden" name="changeId" value={change.id} />
                  <label className="text-sm font-semibold">
                    Or upload fully signed offline PDF
                    <input
                      className={`${inputClass} mt-1 w-full`}
                      name="file"
                      type="file"
                      accept="application/pdf"
                      required
                    />
                  </label>
                  <button className={secondaryButtonClass}>
                    Upload and activate
                  </button>
                </form>
              ) : null}
              {change.offlineSignedDocument ? (
                <a
                  className="mt-3 block text-sm text-sky-700 underline"
                  href={`/api/documents/${change.offlineSignedDocumentId}`}
                >
                  Download signed PDF
                </a>
              ) : null}
            </Panel>
          ))}
        </aside>
      </div>
    </AdminPage>
  );
}
