import { randomUUID } from "node:crypto";
import { enqueueEmail } from "@/integrations/email/outbox";
import { emailTemplates } from "@/integrations/email/templates";
import { prisma } from "@/lib/prisma";
import { STANDARD_AGREEMENT_TITLE, standardAgreementBody } from "./agreement-template";

const reference = () => `AGR-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 4).toUpperCase()}`;

export function oneYearFrom(date = new Date()) {
  const result = new Date(date);
  result.setFullYear(result.getFullYear() + 1);
  return result;
}

/**
 * Save the agreement wording as the next version and issue it for the
 * partner's signature in one step, then email the partner. Callers check
 * permissions. Returns false when an agreement was already issued.
 */
export async function issuePartnerAgreement(input: {
  partnershipId: string;
  actorId: string;
  title?: string;
  body?: string;
  expiresAt?: Date | null;
}) {
  const partner = await prisma.partnership.findUniqueOrThrow({
    where: { id: input.partnershipId },
    include: {
      owner: true,
      partnershipType: true,
      commercialTerms: true,
      agreement: { include: { versions: { orderBy: { version: "desc" }, take: 1 } } },
    },
  });
  if (partner.agreement && partner.agreement.status !== "DRAFT") return false;
  const title = input.title?.trim() || STANDARD_AGREEMENT_TITLE;
  const body = input.body?.trim() || standardAgreementBody(partner.owner.name ?? partner.owner.email, partner.partnershipType.name);
  if (title.length < 5) throw new Error("Give the agreement a title of at least 5 characters.");
  if (body.length < 100) throw new Error("The agreement wording must be at least 100 characters.");
  const expiresAt = input.expiresAt === undefined ? oneYearFrom() : input.expiresAt;
  const version = (partner.agreement?.versions[0]?.version ?? 0) + 1;
  const now = new Date();
  const agreement = await prisma.$transaction(async (tx) => {
    const row = partner.agreement ?? (await tx.partnershipAgreement.create({ data: { partnershipId: partner.id, agreementNumber: reference(), expiresAt } }));
    await tx.partnershipAgreementVersion.create({
      data: {
        agreementId: row.id,
        version,
        title,
        body,
        createdById: input.actorId,
        issuedAt: now,
        termsSnapshot: partner.commercialTerms.map((term) => ({ type: term.type, title: term.title, value: term.value })),
      },
    });
    await tx.partnershipAgreement.update({
      where: { id: row.id },
      data: { currentVersion: version, expiresAt, status: "AWAITING_PARTNER_SIGNATURE" },
    });
    await tx.auditLog.create({
      data: { actorId: input.actorId, action: "partnership.agreement.issue", entityType: "PartnershipAgreement", entityId: row.id, after: { version, title } },
    });
    return row;
  });
  try {
    await enqueueEmail(
      emailTemplates.partnershipApplication(
        partner.owner.email,
        partner.owner.name ?? "Partner",
        agreement.agreementNumber,
        "READY TO SIGN",
        "Your partner agreement is ready. Sign in, open your Partner workspace and sign it on screen. It takes two minutes.",
      ),
      partner.owner.id,
    );
  } catch (error) {
    console.error("Agreement issued; partner notification failed.", error);
  }
  return true;
}

export function initialsFrom(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part[0]!.toUpperCase())
      .join("")
      .slice(0, 12) || "X"
  );
}

const SIGNATURE_PREFIX = "data:image/png;base64,";
export const MAX_SIGNATURE_BYTES = 300_000;

/** A drawn signature must be a PNG data URL of reasonable size. */
export function validSignatureImage(value: unknown): value is string {
  if (typeof value !== "string" || !value.startsWith(SIGNATURE_PREFIX)) return false;
  if (value.length > MAX_SIGNATURE_BYTES) return false;
  const payload = value.slice(SIGNATURE_PREFIX.length);
  if (payload.length < 200 || !/^[A-Za-z0-9+/]+={0,2}$/.test(payload)) return false;
  // PNG magic number: 0x89 'P' 'N' 'G' encodes as "iVBORw0KGgo".
  return payload.startsWith("iVBORw0KGgo");
}
