import { describe, expect, it } from "vitest";
import { buildPartnerSetup, type SetupInput } from "@/domain/partnerships/setup-steps";

function setup(overrides: Partial<SetupInput> = {}) {
  return buildPartnerSetup({
    partnershipId: "p-1",
    status: "CONDITIONALLY_APPROVED",
    suspendedAt: null,
    terminatedAt: null,
    packageTier: "SMALL",
    agreement: null,
    packagesForTier: 2,
    now: new Date("2026-12-24T10:00:00.000Z"),
    ...overrides,
  });
}

describe("partner setup checklist", () => {
  it("asks for a business size when approval did not set one", () => {
    expect(setup({ packageTier: null }).next).toMatchObject({ key: "size", href: "/admin/partnerships/partners/p-1#size" });
  });

  it("then asks to send the agreement", () => {
    expect(setup().next).toMatchObject({ key: "agreement-sent", href: "/admin/partnerships/partners/p-1/agreement" });
  });

  it("shows that we are waiting on the partner's signature", () => {
    expect(setup({ agreement: { status: "AWAITING_PARTNER_SIGNATURE", expiresAt: null } }).next).toMatchObject({ key: "partner-signed", waitingOn: "PARTNER" });
  });

  it("asks staff to accept once the partner has signed", () => {
    expect(setup({ agreement: { status: "AWAITING_INTERNAL_SIGNATURE", expiresAt: null } }).next).toMatchObject({ key: "accepted", actionLabel: "Accept partner" });
  });

  it("treats an expired agreement as not accepted", () => {
    const result = setup({ status: "APPROVED", agreement: { status: "ACTIVE", expiresAt: new Date("2026-01-01T00:00:00.000Z") } });
    expect(result.next?.key).toBe("accepted");
    expect(result.next?.hint).toMatch(/expired/);
  });

  it("flags a size with no live packages", () => {
    expect(setup({ status: "APPROVED", agreement: { status: "ACTIVE", expiresAt: null }, packagesForTier: 0 }).next?.key).toBe("packages");
  });

  it("reports a partner who can order packages as ready", () => {
    const result = setup({ status: "APPROVED", agreement: { status: "ACTIVE", expiresAt: null } });
    expect(result).toMatchObject({ selling: true, next: null });
    expect(result.doneCount).toBe(result.steps.length);
  });

  it("flags a suspended partnership as the first blocker", () => {
    expect(setup({ status: "SUSPENDED", suspendedAt: new Date() }).next?.key).toBe("approved");
  });
});
