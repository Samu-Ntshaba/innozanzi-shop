import Link from "next/link";
import { buttonClass, inputClass, secondaryButtonClass } from "@/components/admin/admin-ui";
import { savePartnerPackage } from "@/domain/partner-packages/actions";
import { DEFAULT_PARTNER_MARGIN, PACKAGE_TIER_LABELS, PACKAGE_TIERS, type PackageTier } from "@/domain/partner-packages/pricing";

type ProductOption = { id: string; name: string; sku: string };

export type PackageFormValues = {
  id?: string;
  name: string;
  description: string | null;
  tier: PackageTier;
  status: "ACTIVE" | "DRAFT" | "ARCHIVED";
  partnerMarginPercent: string;
  extraMarginPercent: string;
  sellingPriceOverride: string | null;
  sortOrder: number;
  items: { productId: string; quantity: number }[];
};

const BLANK_ROWS = 4;

export function PartnerPackageForm({ values, products }: { values: PackageFormValues; products: ProductOption[] }) {
  const rows = [...values.items, ...Array.from({ length: BLANK_ROWS }, () => ({ productId: "", quantity: 1 }))].slice(0, 20);
  return (
    <form action={savePartnerPackage} className="grid gap-4">
      {values.id ? <input name="id" type="hidden" value={values.id} /> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-semibold sm:col-span-2">
          Package name
          <input className={`${inputClass} mt-1 w-full`} defaultValue={values.name} name="name" placeholder="e.g. Small Office Starter" required />
        </label>
        <label className="text-sm font-semibold sm:col-span-2">
          Description <span className="font-normal text-slate-500">(what the partner tells clients)</span>
          <textarea className={`${inputClass} mt-1 min-h-20 w-full`} defaultValue={values.description ?? ""} name="description" />
        </label>
        <label className="text-sm font-semibold">
          For
          <select className={`${inputClass} mt-1 w-full`} defaultValue={values.tier} name="tier">
            {PACKAGE_TIERS.map((tier) => (
              <option key={tier} value={tier}>
                {PACKAGE_TIER_LABELS[tier]} partners
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-semibold">
          Status
          <select className={`${inputClass} mt-1 w-full`} defaultValue={values.status} name="status">
            <option value="ACTIVE">Live: partners can see and order it</option>
            <option value="DRAFT">Draft: hidden from partners</option>
            <option value="ARCHIVED">Archived</option>
          </select>
        </label>
      </div>

      <fieldset className="border border-slate-200 p-3">
        <legend className="px-1 text-sm font-semibold">Products in the package</legend>
        <div className="grid gap-2">
          {rows.map((row, index) => (
            <div className="grid grid-cols-[1fr_6rem] gap-2" key={index}>
              <select aria-label={`Product ${index + 1}`} className={inputClass} defaultValue={row.productId} name={`productId-${index}`}>
                <option value="">{index < values.items.length ? "Remove this product" : "Add a product…"}</option>
                {products.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name} · {product.sku}
                  </option>
                ))}
              </select>
              <input aria-label={`Quantity ${index + 1}`} className={inputClass} defaultValue={row.quantity} max="1000" min="1" name={`quantity-${index}`} type="number" />
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-500">Only published products with a cost price are listed. Save to get more empty rows.</p>
      </fieldset>

      <fieldset className="grid gap-3 border border-slate-200 p-3 sm:grid-cols-3">
        <legend className="px-1 text-sm font-semibold">Pricing</legend>
        <label className="text-sm font-semibold">
          Partner profit %
          <input className={`${inputClass} mt-1 w-full`} defaultValue={values.partnerMarginPercent} max="100" min="0" name="partnerMarginPercent" required step="0.5" type="number" />
          <span className="mt-1 block text-xs font-normal text-slate-500">
            Suggested: {DEFAULT_PARTNER_MARGIN.SMALL}% small, {DEFAULT_PARTNER_MARGIN.MEDIUM}% medium, {DEFAULT_PARTNER_MARGIN.BIG}% big.
          </span>
        </label>
        <label className="text-sm font-semibold">
          Extra Innozanzi margin %
          <input className={`${inputClass} mt-1 w-full`} defaultValue={values.extraMarginPercent} max="50" min="0" name="extraMarginPercent" step="0.5" type="number" />
          <span className="mt-1 block text-xs font-normal text-slate-500">On top of our minimum price. Usually 0.</span>
        </label>
        <label className="text-sm font-semibold">
          Fixed selling price <span className="font-normal text-slate-500">(optional)</span>
          <input className={`${inputClass} mt-1 w-full`} defaultValue={values.sellingPriceOverride ?? ""} min="0" name="sellingPriceOverride" placeholder="Calculated" step="0.01" type="number" />
          <span className="mt-1 block text-xs font-normal text-slate-500">Leave empty to calculate it.</span>
        </label>
        <input name="sortOrder" type="hidden" value={values.sortOrder} />
      </fieldset>

      <div className="flex flex-wrap gap-2">
        <button className={buttonClass}>Save package</button>
        <Link className={secondaryButtonClass} href="/admin/partnerships/packages">
          Back to packages
        </Link>
      </div>
    </form>
  );
}
