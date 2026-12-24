import { orderPartnerPackage } from "@/domain/partner-packages/actions";
import type { PricedPackage } from "@/domain/partner-packages/service";
import { formatZar } from "@/lib/money";

/** One package as the partner sees it: what's inside, what they pay, what they must sell at, what they earn. */
export function PartnerPackageCard({ entry, orderable = true }: { entry: PricedPackage; orderable?: boolean }) {
  const { pkg, price, available } = entry;
  return (
    <article className="flex flex-col rounded-xl border bg-white p-5 shadow-sm">
      <h3 className="text-lg font-black">{pkg.name}</h3>
      {pkg.description ? <p className="mt-1 text-sm text-slate-600">{pkg.description}</p> : null}
      <ul className="mt-3 space-y-1 text-sm">
        {pkg.items.map((item) => (
          <li className="flex justify-between gap-3" key={item.id}>
            <span>{item.product.name}</span>
            <span className="font-semibold">× {item.quantity}</span>
          </li>
        ))}
      </ul>
      {price.ok ? (
        <dl className="mt-4 grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-center">
          <div>
            <dt className="text-[11px] font-semibold uppercase text-slate-500">You pay</dt>
            <dd className="font-black">{formatZar(price.partnerTotal.toString())}</dd>
          </div>
          <div>
            <dt className="text-[11px] font-semibold uppercase text-slate-500">You sell at</dt>
            <dd className="font-black">{formatZar(price.sellingPrice.toString())}</dd>
          </div>
          <div>
            <dt className="text-[11px] font-semibold uppercase text-emerald-700">You earn</dt>
            <dd className="font-black text-emerald-700">{formatZar(price.partnerProfit.toString())}</dd>
          </div>
        </dl>
      ) : (
        <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Price being updated. Please check back soon.</p>
      )}
      {orderable ? (
        <div className="mt-auto pt-4">
          {available && price.ok ? (
            <form action={orderPartnerPackage} className="flex items-end gap-2">
              <input name="packageId" type="hidden" value={pkg.id} />
              <label className="text-xs font-semibold text-slate-600">
                Qty
                <input className="mt-1 block w-20 rounded-lg border px-3 py-2.5" defaultValue="1" max="50" min="1" name="quantity" type="number" />
              </label>
              <button className="flex-1 rounded-lg bg-[#071b33] px-4 py-3 font-bold text-white hover:bg-sky-900">Order and pay</button>
            </form>
          ) : (
            <p className="text-sm font-semibold text-amber-700">Out of stock right now.</p>
          )}
        </div>
      ) : null}
    </article>
  );
}
