import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/domain/auth/session";
import { reviewPartnershipApplication } from "@/domain/partnerships/actions";
import { reviewPartnershipDocument } from "@/domain/partnerships/documents";
import { partnerTierFor } from "@/domain/partner-sales/tiers";
import { FlashNotice } from "@/components/ui/flash-notice";
import {
  AdminPage,
  Panel,
  StatusBadge,
  inputClass,
  tableClass,
} from "@/components/admin/admin-ui";
const DECISIONS = [
  { value: "UNDER_REVIEW", label: "Under review" },
  { value: "DOCUMENTS_REQUIRED", label: "Ask for documents" },
  { value: "DUE_DILIGENCE", label: "Due diligence" },
  { value: "CHANGES_REQUESTED", label: "Ask for changes" },
  { value: "CONDITIONALLY_APPROVED", label: "Approve with conditions" },
  { value: "REJECTED", label: "Reject" },
];
const SIZES = [
  { value: "SMALL", label: "Small" },
  { value: "MEDIUM", label: "Medium" },
  { value: "BIG", label: "Big" },
];
const REVIEWABLE = ["SUBMITTED", "DOCUMENTS_REQUIRED", "UNDER_REVIEW", "DUE_DILIGENCE", "CHANGES_REQUESTED", "CONDITIONALLY_APPROVED"];

export default async function ApplicationReview({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ status?: string; message?: string }>;
}) {
  await requirePermission("partnership.application.review");
  const query = await searchParams;
  const [app, staff] = await Promise.all([
    prisma.partnershipApplication.findUnique({
      where: { id: (await params).id },
      include: {
        applicant: {
          include: { customerProfile: { include: { company: true } } },
        },
        partnershipType: true,
        documents: {
          include: { document: true, verifiedBy: { select: { name: true } } },
        },
        statusHistory: {
          include: { actor: { select: { name: true, email: true } } },
          orderBy: { createdAt: "desc" },
        },
        partnership: true,
      },
    }),
    prisma.user.findMany({
      where: {
        status: "ACTIVE",
        roles: {
          some: {
            role: {
              slug: { in: ["super-administrator", "administrator", "sales"] },
            },
          },
        },
      },
      select: { id: true, name: true, email: true },
      orderBy: { name: "asc" },
    }),
  ]);
  if (!app) notFound();
  const canApprove = REVIEWABLE.includes(app.status);
  const suggestedSize = partnerTierFor(Number(app.estimatedMonthlyValue ?? 0)).key;
  return (
    <AdminPage
      title={app.applicationNumber}
      description={`${app.partnershipType.name} application review`}
      actions={<StatusBadge value={app.status} />}
    >
      <FlashNotice
        className="mb-4"
        message={query.message}
        status={query.status}
        successes={{
          approved: "Approved. The partner has been emailed their agreement to sign on screen.",
          "approved-no-agreement": "Approved, but the agreement could not be sent automatically. Open the partner and send it from the Agreement page.",
          decided: "Decision saved and the applicant notified.",
        }}
      />
      <div className="grid gap-4 xl:grid-cols-[1.5fr_.7fr]">
        <div className="space-y-4">
          <Panel>
            <h2 className="font-bold">Applicant and business</h2>
            <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
              {[
                ["Client", app.applicant.name],
                ["Email", app.applicant.email],
                ["Registered business", app.registeredBusinessName],
                ["Trading name", app.tradingName],
                ["Registration", app.registrationNumber],
                ["VAT", app.vatNumber],
                [
                  "Representative",
                  `${app.representativeName ?? "—"} · ${app.representativeRole ?? "—"}`,
                ],
                ["Purchasing frequency", app.purchasingFrequency],
                [
                  "Estimated monthly value",
                  app.estimatedMonthlyValue
                    ? `R ${Number(app.estimatedMonthlyValue).toLocaleString("en-ZA")}`
                    : "—",
                ],
                ["Categories", app.productCategories.join(", ")],
              ].map(([l, v]) => (
                <div key={l as string}>
                  <dt className="text-xs font-bold uppercase text-slate-500">
                    {l}
                  </dt>
                  <dd className="mt-1">{v || "—"}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-5 border-t pt-4">
              <h3 className="text-xs font-bold uppercase text-slate-500">
                Business profile
              </h3>
              <p className="mt-2 whitespace-pre-wrap text-sm">
                {app.businessProfile}
              </p>
            </div>
          </Panel>
          <Panel>
            <h2 className="font-bold">Document review</h2>
            <table className={`${tableClass} mt-4`}>
              <thead>
                <tr>
                  <th>Type / file</th>
                  <th>Status</th>
                  <th>Decision</th>
                </tr>
              </thead>
              <tbody>
                {app.documents.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <strong>{d.documentType.replaceAll("_", " ")}</strong>
                      <br />
                      <Link
                        className="text-xs text-sky-700 underline"
                        href={`/api/documents/${d.documentId}`}
                        target="_blank"
                      >
                        {d.document.originalName}
                      </Link>
                    </td>
                    <td>
                      <StatusBadge value={d.status} />
                      {d.reviewNote ? (
                        <p className="mt-1 text-xs">{d.reviewNote}</p>
                      ) : null}
                    </td>
                    <td>
                      <form
                        action={reviewPartnershipDocument}
                        className="grid gap-2"
                      >
                        <input type="hidden" name="id" value={d.id} />
                        <input
                          className={inputClass}
                          name="note"
                          placeholder="Review/replacement note"
                        />
                        <div className="flex gap-2">
                          <button
                            className="text-xs font-bold text-emerald-700"
                            name="status"
                            value="ACCEPTED"
                          >
                            Accept
                          </button>
                          <button
                            className="text-xs font-bold text-amber-700"
                            name="status"
                            value="REPLACEMENT_REQUIRED"
                          >
                            Replace
                          </button>
                          <button
                            className="text-xs font-bold text-red-700"
                            name="status"
                            value="REJECTED"
                          >
                            Reject
                          </button>
                        </div>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
          {canApprove ? (
            <section className="border-2 border-emerald-300 bg-emerald-50 p-5 shadow-sm">
              <h2 className="text-lg font-bold text-emerald-950">Approve this partner</h2>
              <p className="mt-1 text-sm text-emerald-900">
                After you have spoken to them, approve here. They are emailed their partner agreement straight away, sign it on screen, and their packages open as soon as you accept it.
              </p>
              <form action={reviewPartnershipApplication} className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                <input name="id" type="hidden" value={app.id} />
                <input name="status" type="hidden" value="APPROVED" />
                <fieldset>
                  <legend className="text-sm font-semibold">Business size (decides their packages)</legend>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {SIZES.map((size) => (
                      <label className="flex cursor-pointer items-center gap-2 border border-emerald-300 bg-white p-3 text-sm font-semibold has-[:checked]:border-emerald-700 has-[:checked]:ring-2 has-[:checked]:ring-emerald-600" key={size.value}>
                        <input defaultChecked={size.value === suggestedSize} name="packageTier" required type="radio" value={size.value} />
                        {size.label}
                      </label>
                    ))}
                  </div>
                  {app.estimatedMonthlyValue ? (
                    <p className="mt-1 text-xs text-emerald-900">
                      Suggested from their estimated monthly sales of R {Number(app.estimatedMonthlyValue).toLocaleString("en-ZA")}.
                    </p>
                  ) : null}
                </fieldset>
                <button className="min-h-11 bg-emerald-700 px-6 font-bold text-white hover:bg-emerald-800">Approve partner</button>
              </form>
            </section>
          ) : app.partnership ? (
            <section className="border border-slate-300 bg-white p-4 text-sm shadow-sm">
              This application is approved.{" "}
              <Link className="font-semibold text-sky-700 underline" href={`/admin/partnerships/partners/${app.partnership.id}`}>
                Open the partner →
              </Link>
            </section>
          ) : null}
          {canApprove ? (
          <details className="border border-slate-300 bg-white shadow-sm">
            <summary className="cursor-pointer px-4 py-3 font-semibold">Other decisions (ask for documents, reject…)</summary>
            <div className="border-t border-slate-200">
          <Panel>
            <h2 className="font-bold">Application decision</h2>
            <form action={reviewPartnershipApplication} className="mt-4 grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="id" value={app.id} />
              <label className="text-sm font-semibold">
                Account manager
                <select className={`${inputClass} mt-1 w-full`} defaultValue={app.accountManagerId ?? ""} name="accountManagerId">
                  <option value="">Unassigned</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name ?? s.email}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-semibold">
                Decision
                <select className={`${inputClass} mt-1 w-full`} name="status">
                  {DECISIONS.map((decision) => (
                    <option key={decision.value} value={decision.value}>
                      {decision.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-semibold sm:col-span-2">
                Message to the applicant
                <textarea className={`${inputClass} mt-1 min-h-24 w-full`} name="reason" placeholder="What do they need to do?" required />
              </label>
              <button className="min-h-11 border border-slate-300 bg-white px-5 font-bold text-slate-800 sm:col-span-2">
                Save decision and notify applicant
              </button>
            </form>
          </Panel>
            </div>
          </details>
          ) : null}
        </div>
        <aside>
          <Panel>
            <h2 className="font-bold">Status history</h2>
            <div className="mt-4 space-y-4">
              {app.statusHistory.map((h) => (
                <div className="border-l-2 border-sky-500 pl-3" key={h.id}>
                  <p className="text-sm font-semibold">
                    {h.toStatus.replaceAll("_", " ")}
                  </p>
                  <p className="text-xs text-slate-500">
                    {h.createdAt.toLocaleString("en-ZA")} ·{" "}
                    {h.actor?.name ?? h.actor?.email ?? "System"}
                  </p>
                  {h.reason ? <p className="mt-1 text-sm">{h.reason}</p> : null}
                </div>
              ))}
            </div>
          </Panel>
        </aside>
      </div>
    </AdminPage>
  );
}
