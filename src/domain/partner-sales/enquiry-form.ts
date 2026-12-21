import { PartnerEnquiryError } from "./partner-enquiry-error";

export const MAX_ENQUIRY_QUANTITY = 10_000;

/**
 * Items come either as per-item quantity inputs (`qty-<itemId>`, 0 = not
 * wanted) or, for older pages, as a JSON `items` array.
 */
export function enquiryItems(formData: FormData) {
  const fromQuantities: Array<{ itemId: string; quantity: number }> = [];
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith("qty-") || typeof value !== "string" || !value.trim()) continue;
    const quantity = Number(value);
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_ENQUIRY_QUANTITY) {
      throw new PartnerEnquiryError(`Quantities must be whole numbers between 0 and ${MAX_ENQUIRY_QUANTITY.toLocaleString("en-ZA")}.`);
    }
    if (quantity > 0) fromQuantities.push({ itemId: key.slice(4), quantity });
  }
  const hasQuantityFields = [...formData.keys()].some((key) => key.startsWith("qty-"));
  if (hasQuantityFields) {
    if (!fromQuantities.length) throw new PartnerEnquiryError("Choose a quantity for at least one item.");
    return fromQuantities;
  }
  try {
    return JSON.parse(String(formData.get("items") ?? "[]")) as unknown;
  } catch {
    throw new PartnerEnquiryError("Choose a quantity for at least one item.");
  }
}

