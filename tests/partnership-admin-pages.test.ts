import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const PARTNERSHIP_ID = "11111111-1111-4111-8111-111111111111";
const REQUEST_ID = "22222222-2222-4222-8222-222222222222";
const PRODUCT_ID = "33333333-3333-4333-8333-333333333333";

const mocks = vi.hoisted(() => ({
  partnerRequestFindUnique: vi.fn(),
  partnerRequestFindMany: vi.fn(),
  partnerRequestCount: vi.fn(),
  productFindMany: vi.fn(),
  productFindUnique: vi.fn(),
  userFindMany: vi.fn(),
  partnershipFindUnique: vi.fn(),
  assignmentCount: vi.fn(),
  settingFindUnique: vi.fn(),
  requirePermission: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    partnerRequest: { findUnique: mocks.partnerRequestFindUnique, findMany: mocks.partnerRequestFindMany, count: mocks.partnerRequestCount },
    product: { findMany: mocks.productFindMany, findUnique: mocks.productFindUnique },
    user: { findMany: mocks.userFindMany },
    partnership: { findUnique: mocks.partnershipFindUnique },
    partnerCatalogueAssignment: { count: mocks.assignmentCount },
    partnerPackage: { count: mocks.assignmentCount },
    siteSetting: { findUnique: mocks.settingFindUnique },
  },
}));
vi.mock("@/domain/auth/session", () => ({ requirePermission: mocks.requirePermission, requireUser: vi.fn(), getAuthContext: vi.fn() }));
vi.mock("@/domain/commerce/settings", async () => ({ getCommerceSettings: async () => (await import("@/domain/commerce/config")).DEFAULT_COMMERCE }));
vi.mock("@/domain/partner-sales/tier-service", async () => {
  const tiers = await import("@/domain/partner-sales/tiers");
  return { partnerTierForPartnership: async () => tiers.evaluatePartnerTier({ paidSalesInWindow: 0, paidSalesCount: 0, declaredMonthlyValue: 30_000 }) };
});
vi.mock("next/navigation", () => ({
  notFound: vi.fn((): never => {
    throw new Error("not-found");
  }),
  redirect: vi.fn(),
  usePathname: () => "/admin/partnerships",
}));

import RequestReview from "@/app/admin/partnerships/requests/[id]/page";
import PartnerRequests from "@/app/admin/partnerships/requests/page";
import PartnerDetail from "@/app/admin/partnerships/partners/[id]/page";

const owner = { id: "u-1", name: "Mpumelelo Moale", email: "partner@example.com" };

function request(status = "SUBMITTED") {
  return {
    id: REQUEST_ID,
    requestNumber: "PR-TEST-1",
    title: "laptops",
    description: "Ten laptops for a school.",
    status,
    urgency: "NORMAL",
    targetPrice: null,
    requiredMargin: null,
    requiredDate: null,
    adminResponse: null,
    internalNote: null,
    assignedToId: null,
    createdAt: new Date("2026-12-22T08:00:00.000Z"),
    partnershipId: PARTNERSHIP_ID,
    partnership: {
      owner,
      partnershipType: { name: "Business Procurement Partner" },
      sourceApplication: { tradingName: "Moale Supplies", registeredBusinessName: null },
    },
    items: [{ id: "i-1", description: "Business laptop", sku: "LAP-1", quantity: 10, productId: PRODUCT_ID }],
    offers: [],
    activities: [],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requirePermission.mockResolvedValue({ user: { id: "admin-1", name: "Admin" }, grants: [] });
  mocks.productFindMany.mockResolvedValue([{ id: PRODUCT_ID, name: "Business laptop", sku: "LAP-1" }]);
  mocks.productFindUnique.mockResolvedValue({
    id: PRODUCT_ID,
    name: "Business laptop",
    regularPrice: { toString: () => "12000" },
    salePrice: null,
    saleStartsAt: null,
    saleEndsAt: null,
    costPrice: { toString: () => "8000" },
    stockStatus: "IN_STOCK",
  });
  mocks.userFindMany.mockResolvedValue([]);
  mocks.settingFindUnique.mockResolvedValue({ value: { enabled: true } });
  mocks.assignmentCount.mockResolvedValue(0);
});

describe("partner request page", () => {
  it("leads with one offer form, prefilled with quantity and a tier-based price", async () => {
    mocks.partnerRequestFindUnique.mockResolvedValue(request());
    const html = renderToStaticMarkup(await RequestReview({ params: Promise.resolve({ id: REQUEST_ID }), searchParams: Promise.resolve({}) }));
    expect(html).toContain("Reply to this request");
    expect(html).toContain("Send offer to partner");
    expect(html).toContain('name="quantity"');
    expect(html).toMatch(/name="quantity"[^>]*value="10"|value="10"[^>]*name="quantity"/);
    expect(html).toContain("suggested partner price");
    expect(html).toContain("Decline request");
    // Status options post real enum values, not display labels with spaces.
    expect(html).toContain('value="AWAITING_SUPPLIER"');
    expect(html).not.toContain(">AWAITING SUPPLIER<");
  });

  it("shows that an offer is waiting on the partner", async () => {
    mocks.partnerRequestFindUnique.mockResolvedValue({
      ...request("OFFER_SENT"),
      offers: [{ id: "o-1", offerNumber: "OFF-1", grandTotal: { toString: () => "120000" }, validUntil: new Date("2026-12-29"), status: "SENT" }],
    });
    const html = renderToStaticMarkup(await RequestReview({ params: Promise.resolve({ id: REQUEST_ID }), searchParams: Promise.resolve({ status: "offer" }) }));
    expect(html).toContain("Waiting for the partner");
    expect(html).toContain("Offer sent.");
    expect(html).toContain("Send a revised offer");
    expect(html).not.toContain("Decline request");
  });

  it("groups the request list into what needs a reply", async () => {
    mocks.partnerRequestFindMany.mockResolvedValue([{ ...request(), _count: { items: 1 } }]);
    mocks.partnerRequestCount.mockResolvedValue(1);
    const html = renderToStaticMarkup(await PartnerRequests({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("Needs your reply");
    expect(html).toContain("10 × Business laptop");
    expect(html).toContain("Moale Supplies");
    expect(html).toContain("Reply →");
  });
});

describe("partner record page", () => {
  it("shows the setup checklist with the next step first", async () => {
    mocks.partnershipFindUnique.mockImplementation(async (args: { select?: unknown }) => {
      const base = {
        id: PARTNERSHIP_ID,
        status: "CONDITIONALLY_APPROVED",
        suspendedAt: null,
        terminatedAt: null,
        packageTier: "SMALL",
        agreement: null,
        salesProfile: null,
      };
      if (args.select) return base;
      return {
        ...base,
        partnerNumber: "PTN-1",
        owner,
        partnershipType: { name: "Business Procurement Partner" },
        accountManager: null,
        sourceApplication: { tradingName: "Moale Supplies", registeredBusinessName: null, representativePhone: "+27 11 555 0100" },
        benefits: [],
        commercialTerms: [],
        requests: [request()],
        packageOrders: [],
        reviews: [],
      };
    });
    const html = renderToStaticMarkup(await PartnerDetail({ params: Promise.resolve({ id: PARTNERSHIP_ID }), searchParams: Promise.resolve({}) }));
    expect(html).toContain("Get this partner selling");
    expect(html).toContain("Agreement sent");
    expect(html).toContain("Send agreement →");
    expect(html).toContain('name="tier"');
    expect(html).toContain("No package orders yet.");
    // Term types post enum values the server accepts.
    expect(html).toContain('value="STANDARD_DISCOUNT"');
  });
});
