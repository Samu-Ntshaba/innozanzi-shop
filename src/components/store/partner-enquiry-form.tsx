const field = "min-h-11 rounded-lg border border-slate-300 bg-white px-3 font-normal";

/**
 * Public quotation request used on a partner's catalogue page and showcases.
 * Posts to the stable enquiry route; the client chooses a quantity per item
 * (0 = not needed). Innozanzi prices the request, the partner reviews it and
 * sends the approved quotation to the client.
 */
export function PartnerEnquiryForm({
  partnerSlug,
  partnerName,
  publicId,
  accessToken,
  items,
  preselectedItemId,
  submitted,
  status,
  message,
}: {
  partnerSlug: string;
  partnerName: string;
  publicId?: string;
  accessToken?: string;
  items: Array<{ id: string; title: string }>;
  preselectedItemId?: string;
  submitted?: boolean;
  status?: string;
  message?: string;
}) {
  return (
    <div className="rounded-2xl border border-sky-200 bg-sky-50 p-5 sm:p-8">
      <h2 className="text-2xl font-black text-slate-950">Request a quotation</h2>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-700">
        Choose what your organisation needs. {partnerName} will send you a current, approved quotation issued by
        Innozanzi; no account is required.
      </p>
      {submitted ? (
        <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-900" role="status">
          Thank you — your quotation request was received. {partnerName} will be in touch shortly.
        </div>
      ) : null}
      {status === "error" ? (
        <div className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm font-semibold text-rose-900" role="alert">
          {message?.slice(0, 200) || "We could not submit that request. Please check the fields and try again."}
        </div>
      ) : null}
      {items.length ? (
        <form action="/api/partner-sales/enquiries" className="mt-6 grid gap-4 sm:grid-cols-2" method="post">
          <input name="partnerSlug" type="hidden" value={partnerSlug} />
          {publicId ? <input name="publicId" type="hidden" value={publicId} /> : null}
          {accessToken ? <input name="accessToken" type="hidden" value={accessToken} /> : null}
          <fieldset className="grid gap-2 rounded-xl border border-slate-200 bg-white p-4 sm:col-span-2">
            <legend className="px-1 text-sm font-bold text-slate-900">Items and quantities</legend>
            {items.map((item) => (
              <label className="flex items-center justify-between gap-4 border-b border-slate-100 py-2 text-sm last:border-0" key={item.id}>
                <span className="min-w-0 font-semibold text-slate-800">{item.title}</span>
                <input
                  aria-label={`Quantity for ${item.title}`}
                  className="min-h-10 w-24 shrink-0 rounded-lg border border-slate-300 px-3 text-right"
                  defaultValue={items.length === 1 || item.id === preselectedItemId ? 1 : 0}
                  inputMode="numeric"
                  max={10000}
                  min={0}
                  name={`qty-${item.id}`}
                  step={1}
                  type="number"
                />
              </label>
            ))}
            <p className="text-xs text-slate-500">Set the quantity to 0 for anything you do not need.</p>
          </fieldset>
          <label className="grid gap-1 text-sm font-bold">
            Company
            <input autoComplete="organization" className={field} maxLength={160} name="companyName" required />
          </label>
          <label className="grid gap-1 text-sm font-bold">
            Contact name
            <input autoComplete="name" className={field} maxLength={120} name="contactName" required />
          </label>
          <label className="grid gap-1 text-sm font-bold">
            Email
            <input autoComplete="email" className={field} maxLength={254} name="email" required type="email" />
          </label>
          <label className="grid gap-1 text-sm font-bold">
            Phone <span className="font-normal text-slate-500">(optional)</span>
            <input autoComplete="tel" className={field} maxLength={40} name="phone" type="tel" />
          </label>
          <label className="grid gap-1 text-sm font-bold sm:col-span-2">
            Delivery destination
            <input autoComplete="street-address" className={field} maxLength={500} name="destination" placeholder="Street address, suburb, city" required />
          </label>
          <label className="grid gap-1 text-sm font-bold sm:col-span-2">
            When do you need it?
            <input className={field} maxLength={120} name="timing" placeholder="e.g. Within two weeks" required />
          </label>
          <label className="grid gap-1 text-sm font-bold sm:col-span-2">
            Delivery instructions <span className="font-normal text-slate-500">(optional)</span>
            <textarea className={`${field} min-h-24 py-2`} maxLength={2000} name="deliveryInstructions" />
          </label>
          <label className="flex gap-3 text-sm sm:col-span-2">
            <input className="mt-1" name="consent" required type="checkbox" />
            I consent to Innozanzi and {partnerName} using these details to respond to this quotation request.
          </label>
          <button className="min-h-12 rounded-xl bg-sky-700 px-5 text-sm font-black text-white hover:bg-sky-800 sm:col-span-2" type="submit">
            Request quotation
          </button>
        </form>
      ) : (
        <p className="mt-5 text-sm text-slate-600">The catalogue is being updated. Please contact the partner team directly.</p>
      )}
    </div>
  );
}
