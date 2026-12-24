import Link from "next/link";
import type { PartnerSetup } from "@/domain/partnerships/setup-steps";

/** "Get this partner selling" checklist: one obvious next action, everything else at a glance. */
export function PartnerSetupChecklist({ setup, compact = false }: { setup: PartnerSetup; compact?: boolean }) {
  const percent = Math.round((setup.doneCount / setup.steps.length) * 100);
  return (
    <section className="border border-slate-300 bg-white shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
        <div>
          <h2 className="font-semibold text-slate-950">{setup.selling ? "Ready: this partner can order packages" : "Get this partner selling"}</h2>
          <p className="text-xs text-slate-500">
            {setup.doneCount} of {setup.steps.length} steps done
          </p>
        </div>
        {setup.storefrontPath ? (
          <a className="text-sm font-semibold text-sky-700 underline" href={setup.storefrontPath} rel="noreferrer" target="_blank">
            View their storefront ↗
          </a>
        ) : null}
      </header>
      <div className="px-4 pt-3">
        <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-slate-100">
          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${percent}%` }} />
        </div>
      </div>
      {setup.next ? (
        <div className={`m-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4 ${setup.next.waitingOn === "PARTNER" ? "border-amber-200 bg-amber-50" : "border-sky-200 bg-sky-50"}`}>
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
              {setup.next.waitingOn === "PARTNER" ? "Waiting on the partner" : "Next step"}
            </p>
            <p className="font-semibold text-slate-950">{setup.next.label}</p>
            <p className="text-sm text-slate-700">{setup.next.hint}</p>
          </div>
          <Link
            className={setup.next.waitingOn === "PARTNER" ? "border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800" : "bg-sky-700 px-4 py-2 text-sm font-bold text-white hover:bg-sky-800"}
            href={setup.next.href}
          >
            {setup.next.actionLabel} →
          </Link>
        </div>
      ) : null}
      {compact ? null : (
        <ol className="grid gap-1 px-4 pb-4 sm:grid-cols-2">
          {setup.steps.map((step, index) => (
            <li className="flex items-center gap-2 text-sm" key={step.key}>
              <span
                aria-hidden="true"
                className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold ${step.done ? "bg-emerald-500 text-white" : setup.next?.key === step.key ? "bg-sky-700 text-white" : "bg-slate-200 text-slate-600"}`}
              >
                {step.done ? "✓" : index + 1}
              </span>
              {step.done ? (
                <span className="text-slate-500">{step.label}</span>
              ) : (
                <Link className="font-medium text-slate-900 hover:text-sky-700" href={step.href}>
                  {step.label}
                </Link>
              )}
              <span className="sr-only">{step.done ? "done" : "to do"}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
