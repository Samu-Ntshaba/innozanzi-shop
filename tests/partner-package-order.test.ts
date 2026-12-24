import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_COMMERCE } from "@/domain/commerce/config";
import { innozanziPrice } from "@/domain/commerce/engine";

const PACKAGE_ID = "11111111-1111-4111-8111-111111111111";
const PARTNERSHIP_ID = "22222222-2222-4222-8222-222222222222";

const mocks = vi.hoisted(() => {
  const tx = {
    quotationRequest: { create: vi.fn() },
    quotation: { create: vi.fn() },
    quotationVersion: { create: vi.fn() },
    partnerPackageOrder: { create: vi.fn() },
    auditLog: { create: vi.fn() },
  };
  return {
    tx,
    partnershipFindFirst: vi.fn(),
    partnershipFindUniqueOrThrow: vi.fn(),
    packageFindUnique: vi.fn(),
    redirect: vi.fn((url: string) => {
      throw new Error(`redirect:${url}`);
    }),
    sendStaffEmail: vi.fn(),
  };
});

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: async (run: (client: typeof mocks.tx) => unknown) => run(mocks.tx),
    partnership: { findFirst: mocks.partnershipFindFirst, findUniqueOrThrow: mocks.partnershipFindUniqueOrThrow },
    partnerPackage: { findUnique: mocks.packageFindUnique },
  },
}));
vi.mock("@/domain/auth/session", () => ({
  requireUser: async () => ({ user: { id: "user-1", name: "Mpumelelo Moale", email: "partner@example.com" } }),
  requirePermission: vi.fn(),
}));
vi.mock("@/domain/commerce/settings", () => ({ getCommerceSettings: async () => DEFAULT_COMMERCE }));
vi.mock("@/domain/notifications/role-email", () => ({ sendStaffEmail: mocks.sendStaffEmail }));
vi.mock("@/domain/partner-sales/tier-service", () => ({ partnerTierForPartnership: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { orderPartnerPackage } from "@/domain/partner-packages/actions";

const product = (overrides: Record<string, unknown> = {}) => ({
  id: "product-1",
  name: "Business laptop",
  sku: "LAP-1",
  costPrice: { toString: () => "8000" },
  regularPrice: { toString: () => "12000" },
  salePrice: null,
  saleStartsAt: null,
  saleEndsAt: null,
  stockStatus: "IN_STOCK",
  status: "PUBLISHED",
  deletedAt: null,
  ...overrides,
});

function pkg(overrides: Record<string, unknown> = {}) {
  return {
    id: PACKAGE_ID,
    name: "Small Office Starter",
    tier: "SMALL",
    status: "ACTIVE",
    extraMarginPercent: { toString: () => "0" },
    partnerMarginPercent: { toString: () => "15" },
    sellingPriceOverride: null,
    items: [{ id: "item-1", productId: "product-1", quantity: 2, product: product() }],
    _count: { orders: 0 },
    ...overrides,
  };
}

function form(quantity = "1") {
  const data = new FormData();
  data.set("packageId", PACKAGE_ID);
  data.set("quantity", quantity);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.partnershipFindFirst.mockResolvedValue({
    id: PARTNERSHIP_ID,
    status: "APPROVED",
    suspendedAt: null,
    packageTier: "SMALL",
    agreement: { status: "ACTIVE", expiresAt: null },
  });
  mocks.partnershipFindUniqueOrThrow.mockResolvedValue({
    id: PARTNERSHIP_ID,
    partnerNumber: "PTN-1",
    sourceApplication: { tradingName: "Moale Supplies", registeredBusinessName: null, representativePhone: null },
  });
  mocks.packageFindUnique.mockResolvedValue(pkg());
  mocks.tx.quotationRequest.create.mockResolvedValue({ id: "qr-1" });
  mocks.tx.quotation.create.mockResolvedValue({ id: "quote-1" });
});

describe("ordering a partner package", () => {
  it("creates an accepted final quotation at our protected price, ready for payment", async () => {
    await expect(orderPartnerPackage(form("2"))).rejects.toThrow("redirect:/account/quotations?partnerPackage=ordered");
    const quote = mocks.tx.quotation.create.mock.calls[0][0].data;
    const floor = innozanziPrice(8000, DEFAULT_COMMERCE).floor.gross;
    expect(quote).toMatchObject({ kind: "FINAL", status: "ACCEPTED", version: 1, acceptedVersion: 1, customerId: "user-1" });
    // The checkout only accepts an exact, accepted amount and prices at or above the protected floor.
    expect(quote.acceptedAmount.eq(quote.grandTotal)).toBe(true);
    expect(quote.items.create[0].quantity).toBe(4);
    expect(quote.items.create[0].unitPrice.gte(floor)).toBe(true);
    expect(quote.grandTotal.eq(quote.items.create[0].unitPrice.mul(4))).toBe(true);
    expect(mocks.tx.partnerPackageOrder.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ packageId: PACKAGE_ID, partnershipId: PARTNERSHIP_ID, quotationId: "quote-1", quantity: 2 }),
    });
    expect(mocks.sendStaffEmail).toHaveBeenCalled();
  });

  it("refuses until the agreement is signed and accepted", async () => {
    mocks.partnershipFindFirst.mockResolvedValue({ id: PARTNERSHIP_ID, status: "CONDITIONALLY_APPROVED", suspendedAt: null, packageTier: "SMALL", agreement: { status: "AWAITING_PARTNER_SIGNATURE", expiresAt: null } });
    await expect(orderPartnerPackage(form())).rejects.toThrow(/redirect:\/account\/partner\/packages\?status=error/);
    expect(mocks.tx.quotation.create).not.toHaveBeenCalled();
  });

  it("refuses packages for a different business size", async () => {
    mocks.packageFindUnique.mockResolvedValue(pkg({ tier: "BIG" }));
    await expect(orderPartnerPackage(form())).rejects.toThrow(/not%20available/);
    expect(mocks.tx.quotation.create).not.toHaveBeenCalled();
  });

  it("refuses when an item is out of stock", async () => {
    mocks.packageFindUnique.mockResolvedValue(pkg({ items: [{ id: "item-1", productId: "product-1", quantity: 1, product: product({ stockStatus: "OUT_OF_STOCK" }) }] }));
    await expect(orderPartnerPackage(form())).rejects.toThrow(/out%20of%20stock/);
    expect(mocks.tx.quotation.create).not.toHaveBeenCalled();
  });
});
