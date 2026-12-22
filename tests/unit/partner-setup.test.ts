import { describe, expect, it } from "vitest";
import { buildPartnerSetup } from "@/domain/partnerships/setup-steps";

const readyProfile = {
  status: "ACTIVE",
  publicSlug: "acme",
  displayName: "Acme",
  publicCatalogueEnabled: true,
  logoDocumentId: "logo-1",
  contactName: "Alex",
  contactEmail: "alex@acme.example",
  contactPhone: "+27 11 555 0100",
};

function setup(overrides: Partial<Parameters<typeof buildPartnerSetup>[0]> = {}) {
  return buildPartnerSetup({
    partnershipId: "p-1",
    status: "CONDITIONALLY_APPROVED",
    suspendedAt: null,
    terminatedAt: null,
    agreement: null,
    salesProfile: null,
    activeProducts: 0,
    channelEnabled: true,
    now: new Date("2026-12-22T10:00:00.000Z"),
    ...overrides,
  });
}

describe("partner setup checklist", () => {
  it("starts a newly approved partner at sending the agreement", () => {
    const result = setup();
    expect(result.steps[0].done).toBe(true);
    expect(result.next).toMatchObject({ key: "agreement-sent", href: "/admin/partnerships/partners/p-1/agreement" });
    expect(result.selling).toBe(false);
  });

  it("shows that Innozanzi is waiting on the partner's signature", () => {
    const result = setup({ agreement: { status: "AWAITING_PARTNER_SIGNATURE", expiresAt: null } });
    expect(result.next).toMatchObject({ key: "partner-signed", waitingOn: "PARTNER" });
  });

  it("asks staff to countersign once the partner has signed", () => {
    expect(setup({ agreement: { status: "AWAITING_INTERNAL_SIGNATURE", expiresAt: null } }).next?.key).toBe("countersigned");
  });

  it("treats an expired agreement as not countersigned", () => {
    const result = setup({ status: "APPROVED", agreement: { status: "ACTIVE", expiresAt: new Date("2026-01-01T00:00:00.000Z") } });
    expect(result.next?.key).toBe("countersigned");
    expect(result.next?.hint).toMatch(/expired/);
  });

  it("walks through storefront details, products and going live", () => {
    const signed = { status: "APPROVED", agreement: { status: "ACTIVE", expiresAt: null } };
    expect(setup({ ...signed, channelEnabled: false }).next?.key).toBe("channel");
    expect(setup({ ...signed, salesProfile: { ...readyProfile, logoDocumentId: null } }).next?.key).toBe("profile");
    expect(setup({ ...signed, salesProfile: readyProfile }).next?.key).toBe("products");
    expect(setup({ ...signed, salesProfile: { ...readyProfile, publicCatalogueEnabled: false }, activeProducts: 3 }).next?.key).toBe("live");
  });

  it("reports a fully set-up partner as selling with a storefront link", () => {
    const result = setup({ status: "APPROVED", agreement: { status: "ACTIVE", expiresAt: null }, salesProfile: readyProfile, activeProducts: 2 });
    expect(result).toMatchObject({ selling: true, next: null, storefrontPath: "/p/acme" });
    expect(result.doneCount).toBe(result.steps.length);
  });

  it("flags a suspended partnership as the first blocker", () => {
    expect(setup({ status: "SUSPENDED", suspendedAt: new Date() }).next?.key).toBe("approved");
  });
});
