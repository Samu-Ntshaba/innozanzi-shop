"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { savePartnershipDraftSecure, type PartnershipFormState } from "@/domain/partnerships/draft-actions";
import { createPartnerRequest, submitPartnershipApplication, type PartnerRequestFormState } from "@/domain/partnerships/actions";
import { uploadPartnershipDocumentState } from "@/domain/partnerships/documents";

const initialState: PartnershipFormState = {};
const uploadInitialState: { error?: string; success?: string } = {};

function ActionButton({ idle, pending, className }: { idle: string; pending: string; className: string }) {
  const status = useFormStatus();
  return <button className={`${className} disabled:cursor-wait disabled:opacity-60`} disabled={status.pending}>{status.pending ? pending : idle}</button>;
}

export function PartnershipDraftForm({ children, className, buttonLabel }: { children: React.ReactNode; className: string; buttonLabel: string }) {
  const [state, action] = useActionState(savePartnershipDraftSecure, initialState);
  return <form action={action} className={className}>
    {children}
    {state.error ? <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-800 sm:col-span-2" role="alert">{state.error}</p> : null}
    <ActionButton className="min-h-12 rounded-lg bg-sky-700 px-5 font-bold text-white sm:col-span-2" idle={buttonLabel} pending="Saving…" />
  </form>;
}

export function PartnershipSubmitForm({ children, className }: { children: React.ReactNode; className: string }) {
  const [state, action] = useActionState(submitPartnershipApplication, initialState);
  return <form action={action} className={className}>
    {children}
    {state.error ? <p className="mt-4 rounded-lg border border-red-200 bg-white p-3 text-sm font-semibold text-red-800" role="alert">{state.error}</p> : null}
    <ActionButton className="mt-5 min-h-12 rounded-lg bg-emerald-700 px-5 py-3 font-bold text-white" idle="Submit application for review" pending="Submitting for review…" />
  </form>;
}

export function PartnershipUploadForm({ children, className }: { children: React.ReactNode; className: string }) {
  const [state, action] = useActionState(uploadPartnershipDocumentState, uploadInitialState);
  return <form action={action} className={className}>
    {children}
    {state.error ? <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-800 sm:col-span-2" role="alert">{state.error}</p> : null}
    {state.success ? <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800 sm:col-span-2" role="status">{state.success}</p> : null}
    <ActionButton className="min-h-12 rounded-lg bg-slate-900 px-5 py-3 font-bold text-white sm:col-span-2" idle="Upload document" pending="Uploading securely…" />
  </form>;
}

export function PartnershipActionButton({ idle, pending, className }: { idle: string; pending: string; className: string }) {
  return <ActionButton idle={idle} pending={pending} className={className} />;
}

const requestTypes = [
  ["ECOMMERCE_SOURCING", "Stock to resell", "Products you want added to your catalogue to sell to your clients."],
  ["BUSINESS_PROCUREMENT", "Business procurement", "A once-off purchase for a specific client or project."],
  ["RECURRING_SUPPLY", "Recurring supply", "The same products on a regular schedule."],
  ["PROJECT", "Project", "A larger multi-product solution with a deadline."],
  ["PRODUCT_RECOMMENDATION", "Product recommendation", "Ask Innozanzi to suggest the right product for a need."],
] as const;
const urgencies = [
  ["NORMAL", "Normal"],
  ["URGENT", "Urgent"],
  ["PROJECT", "Project timeline"],
] as const;

function FieldError({ message }: { message?: string }) {
  return message ? <span className="mt-1 block text-xs font-semibold text-red-700">{message}</span> : null;
}

/** Partner product/sourcing request with inline validation feedback. */
export function PartnerRequestForm({ defaults }: { defaults: { type?: string; sku?: string; title?: string } }) {
  const [state, action] = useActionState(createPartnerRequest, {} as PartnerRequestFormState);
  const errors = state.fieldErrors ?? {};
  const input = "mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 font-normal";
  const defaultType = requestTypes.some(([value]) => value === defaults.type) ? defaults.type : "ECOMMERCE_SOURCING";
  return (
    <form action={action} className="mt-7 grid gap-4 rounded-xl border bg-white p-5 text-sm font-semibold text-slate-800 sm:grid-cols-2" noValidate>
      {state.error ? (
        <p className="rounded-lg border border-red-200 bg-red-50 p-3 font-semibold text-red-800 sm:col-span-2" role="alert">
          {state.error}
        </p>
      ) : null}
      <fieldset className="grid gap-2 sm:col-span-2">
        <legend className="mb-1">What do you need?</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {requestTypes.map(([value, title, description]) => (
            <label className="flex cursor-pointer gap-3 rounded-lg border border-slate-200 p-3 font-normal has-[:checked]:border-sky-500 has-[:checked]:bg-sky-50" key={value}>
              <input className="mt-1" defaultChecked={value === defaultType} name="type" type="radio" value={value} />
              <span>
                <span className="block font-bold">{title}</span>
                <span className="text-xs text-slate-600">{description}</span>
              </span>
            </label>
          ))}
        </div>
        <FieldError message={errors.type} />
      </fieldset>
      <label className="sm:col-span-2">
        Request title
        <input className={input} defaultValue={defaults.title} maxLength={180} name="title" placeholder="e.g. 20 x business laptops for resale" required />
        <FieldError message={errors.title} />
      </label>
      <label>
        Product code / SKU <span className="font-normal text-slate-500">(if known)</span>
        <input className={input} defaultValue={defaults.sku} maxLength={100} name="sku" />
      </label>
      <label>
        Quantity
        <input className={input} defaultValue="1" min="1" max="10000" name="quantity" required step="1" type="number" />
        <FieldError message={errors.quantity} />
      </label>
      <label>
        Urgency
        <select className={input} defaultValue="NORMAL" name="urgency">
          {urgencies.map(([value, title]) => (
            <option key={value} value={value}>
              {title}
            </option>
          ))}
        </select>
        <FieldError message={errors.urgency} />
      </label>
      <label>
        Needed by <span className="font-normal text-slate-500">(optional)</span>
        <input className={input} name="requiredDate" type="date" />
        <FieldError message={errors.requiredDate} />
      </label>
      <label>
        Target client price per unit (R) <span className="font-normal text-slate-500">(optional)</span>
        <input className={input} min="0" name="targetPrice" step="0.01" type="number" />
        <FieldError message={errors.targetPrice} />
      </label>
      <label>
        Margin you need % <span className="font-normal text-slate-500">(optional)</span>
        <input className={input} max="100" min="0" name="requiredMargin" step="0.1" type="number" />
        <FieldError message={errors.requiredMargin} />
      </label>
      <label>
        Where will you sell it? <span className="font-normal text-slate-500">(optional)</span>
        <input className={input} maxLength={150} name="marketplace" placeholder="e.g. Own clients, Takealot, retail store" />
      </label>
      <label>
        Delivery location <span className="font-normal text-slate-500">(optional)</span>
        <input className={input} maxLength={500} name="deliveryLocation" />
      </label>
      <label className="sm:col-span-2">
        Recurring schedule <span className="font-normal text-slate-500">(if applicable)</span>
        <input className={input} maxLength={300} name="recurringSchedule" placeholder="e.g. 10 units every month" />
      </label>
      <label className="sm:col-span-2">
        Product, specifications and requirements
        <textarea className={`${input} min-h-32 py-2`} maxLength={5000} name="description" required />
        <FieldError message={errors.description} />
      </label>
      <label className="sm:col-span-2">
        Additional note <span className="font-normal text-slate-500">(optional)</span>
        <textarea className={`${input} min-h-20 py-2`} maxLength={2000} name="customerNote" />
      </label>
      <ActionButton className="min-h-12 rounded-lg bg-[#071b33] px-5 font-bold text-white sm:col-span-2" idle="Submit request" pending="Submitting…" />
    </form>
  );
}
