import { beforeEach, describe, expect, it, vi } from "vitest";

const APP_ID = "11111111-1111-4111-8111-111111111111";
const PARTNERSHIP_ID = "22222222-2222-4222-8222-222222222222";
const AGREEMENT_ID = "33333333-3333-4333-8333-333333333333";
const SIGNATURE = `data:image/png;base64,iVBORw0KGgo${"A".repeat(400)}`;

const mocks = vi.hoisted(() => {
  const tx = {
    partnershipApplication: { update: vi.fn() },
    partnershipStatusHistory: { create: vi.fn() },
    partnership: { create: vi.fn(), update: vi.fn() },
    partnershipReview: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    auditLog: { create: vi.fn() },
  };
  return {
    tx,
    applicationFind: vi.fn(),
    partnershipFindFirst: vi.fn(),
    partnershipFindUnique: vi.fn(),
    agreementFindFirst: vi.fn(),
    signatureCreate: vi.fn(),
    agreementUpdate: vi.fn(),
    auditCreate: vi.fn(),
    issuePartnerAgreement: vi.fn(),
    sendStaffEmail: vi.fn(),
    redirect: vi.fn((url: string) => {
      throw new Error(`redirect:${url}`);
    }),
  };
});

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: async (arg: unknown) => (typeof arg === "function" ? (arg as (client: typeof mocks.tx) => unknown)(mocks.tx) : Promise.all(arg as Promise<unknown>[])),
    partnershipApplication: { findUniqueOrThrow: mocks.applicationFind },
    partnership: { findFirst: mocks.partnershipFindFirst, findUnique: mocks.partnershipFindUnique },
    partnershipAgreement: { findFirst: mocks.agreementFindFirst, update: mocks.agreementUpdate },
    partnershipAgreementSignature: { create: mocks.signatureCreate },
    auditLog: { create: mocks.auditCreate },
  },
}));
vi.mock("@/domain/auth/session", () => ({
  requirePermission: async () => ({ user: { id: "admin-1", name: "Admin Person", email: "admin@example.com" }, grants: [] }),
  requireUser: async () => ({ user: { id: "user-1", name: "Mpumelelo Moale", email: "partner@example.com" } }),
}));
vi.mock("@/domain/partnerships/agreement-service", async (original) => ({
  ...(await original<typeof import("@/domain/partnerships/agreement-service")>()),
  issuePartnerAgreement: mocks.issuePartnerAgreement,
}));
vi.mock("@/integrations/email/outbox", () => ({ enqueueEmail: vi.fn() }));
vi.mock("@/domain/notifications/role-email", () => ({ sendStaffEmail: mocks.sendStaffEmail }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": "test" }) }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { reviewPartnershipApplication } from "@/domain/partnerships/actions";
import { signPartnershipAgreementAsPartner } from "@/domain/partnerships/agreement-actions";

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.applicationFind.mockResolvedValue({
    id: APP_ID,
    applicationNumber: "PA-1",
    status: "SUBMITTED",
    userId: "user-1",
    partnershipTypeId: "type-1",
    applicant: { email: "partner@example.com", name: "Mpumelelo Moale" },
    partnershipType: { reviewFrequencyMonths: 12 },
    partnership: null,
  });
  mocks.partnershipFindFirst.mockResolvedValue(null);
  mocks.tx.partnership.create.mockResolvedValue({ id: PARTNERSHIP_ID });
  mocks.tx.partnershipReview.findFirst.mockResolvedValue(null);
  mocks.partnershipFindUnique.mockResolvedValue({ id: PARTNERSHIP_ID });
  mocks.issuePartnerAgreement.mockResolvedValue(true);
});

describe("one-click approval", () => {
  it("approves with a business size, no essay needed, and sends the agreement", async () => {
    await expect(reviewPartnershipApplication(form({ id: APP_ID, status: "APPROVED", packageTier: "MEDIUM" }))).rejects.toThrow(`redirect:/admin/partnerships/applications/${APP_ID}?status=approved`);
    expect(mocks.tx.partnership.create).toHaveBeenCalledWith({ data: expect.objectContaining({ status: "APPROVED", packageTier: "MEDIUM" }) });
    expect(mocks.issuePartnerAgreement).toHaveBeenCalledWith({ partnershipId: PARTNERSHIP_ID, actorId: "admin-1" });
  });

  it("asks for the business size before approving", async () => {
    await expect(reviewPartnershipApplication(form({ id: APP_ID, status: "APPROVED" }))).rejects.toThrow(/status=error.*small/);
    expect(mocks.tx.partnership.create).not.toHaveBeenCalled();
  });

  it("still needs a message for non-approval decisions, which no longer crash on labels", async () => {
    await expect(reviewPartnershipApplication(form({ id: APP_ID, status: "DOCUMENTS_REQUIRED" }))).rejects.toThrow(/status=error/);
    await expect(reviewPartnershipApplication(form({ id: APP_ID, status: "DOCUMENTS_REQUIRED", reason: "Please upload your CIPC certificate." }))).rejects.toThrow(/status=decided/);
    expect(mocks.issuePartnerAgreement).not.toHaveBeenCalled();
  });
});

describe("signing on screen", () => {
  beforeEach(() => {
    mocks.agreementFindFirst.mockResolvedValue({ id: AGREEMENT_ID, versions: [{ id: "version-1", version: 1 }], partnership: { id: PARTNERSHIP_ID, partnerNumber: "PTN-1" } });
  });

  it("requires a drawn signature", async () => {
    await expect(signPartnershipAgreementAsPartner(form({ agreementId: AGREEMENT_ID, legalName: "Mpumelelo Moale", consent: "on" }))).rejects.toThrow(/status=error.*signature/);
    expect(mocks.signatureCreate).not.toHaveBeenCalled();
  });

  it("records the drawing, name and consent, then alerts staff to accept", async () => {
    await expect(signPartnershipAgreementAsPartner(form({ agreementId: AGREEMENT_ID, legalName: "Mpumelelo Moale", consent: "on", signatureImage: SIGNATURE }))).rejects.toThrow("redirect:/account/partner/agreement?status=signed");
    expect(mocks.signatureCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ signerRole: "PARTNER", legalName: "Mpumelelo Moale", initials: "MM", signatureImage: SIGNATURE, userAgent: "test" }),
    });
    expect(mocks.agreementUpdate).toHaveBeenCalledWith({ where: { id: AGREEMENT_ID }, data: { status: "AWAITING_INTERNAL_SIGNATURE" } });
    expect(mocks.sendStaffEmail).toHaveBeenCalled();
  });
});
