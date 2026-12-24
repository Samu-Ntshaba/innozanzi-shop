"use server";
import{revalidatePath}from"next/cache";import{redirect}from"next/navigation";import{z}from"zod";import{prisma}from"@/lib/prisma";import{requirePermission,requireUser}from"@/domain/auth/session";import{enqueueEmail}from"@/integrations/email/outbox";import{emailTemplates}from"@/integrations/email/templates";import{sendStaffEmail}from"@/domain/notifications/role-email";import{requestSchema}from"./schemas";import{partnerNumber,partnerRequestNumber,partnershipEligibility,reviewDate}from"./service";import{issuePartnerAgreement}from"./agreement-service";
export async function submitPartnershipApplication(_previous:{error?:string},formData:FormData):Promise<{error?:string}>{const ctx=await requireUser();const parsed=z.string().uuid().safeParse(formData.get("id"));if(!parsed.success)return{error:"Application draft not found."};const id=parsed.data;const accepted=formData.get("termsAccepted")==="on"&&formData.get("accuracyDeclared")==="on"&&formData.get("verificationConsent")==="on";if(!accepted)return{error:"Accept the terms, accuracy declaration and verification consent."};const eligibility=await partnershipEligibility(ctx.user.id);if(!eligibility.eligible)return{error:eligibility.reasons.join(" ")};const app=await prisma.partnershipApplication.findFirst({where:{id,userId:ctx.user.id,status:{in:["DRAFT","CHANGES_REQUESTED","DOCUMENTS_REQUIRED"]}},include:{partnershipType:true,documents:true}});if(!app)return{error:"This application is no longer available for submission."};const required=[app.registeredBusinessName,app.registrationNumber,app.businessAddress,app.representativeName,app.representativeRole,app.representativePhone,app.businessProfile,app.purchasingFrequency];if(required.some(x=>!x)||!app.productCategories.length)return{error:"Complete the company details and purchasing profile before submitting."};const uploaded=new Set(app.documents.map(d=>d.documentType));const missing=app.partnershipType.requiredDocumentTypes.filter(type=>!uploaded.has(type));if(missing.length)return{error:`Upload the required documents: ${missing.map(type=>type.replaceAll("_"," ")).join(", ")}.`};try{await prisma.$transaction([prisma.partnershipApplication.update({where:{id},data:{status:"SUBMITTED",currentStep:3,termsAcceptedAt:new Date(),accuracyDeclaredAt:new Date(),verificationConsentAt:new Date(),submittedAt:new Date()}}),prisma.partnershipStatusHistory.create({data:{applicationId:id,fromStatus:app.status,toStatus:"SUBMITTED",actorId:ctx.user.id}}),prisma.auditLog.create({data:{actorId:ctx.user.id,action:"partnership.application.submit",entityType:"PartnershipApplication",entityId:id,after:{applicationNumber:app.applicationNumber,track:app.partnershipType.track}}})])}catch(error){console.error("Unable to submit partnership application",error);return{error:"We could not submit the application. Your draft is safe; please try again."}}try{await Promise.all([enqueueEmail(emailTemplates.partnershipApplication(ctx.user.email,ctx.user.name??"Customer",app.applicationNumber,"SUBMITTED"),ctx.user.id),sendStaffEmail("PARTNERSHIP_APPLICATION",emailTemplates.partnershipAdminAlert(app.applicationNumber,ctx.user.name??ctx.user.email,app.partnershipType.name))])}catch(error){console.error("Partnership submission notification failed",error)}redirect("/account/partnership?submitted=true")}
const DECISION_STATUSES = ["DOCUMENTS_REQUIRED", "UNDER_REVIEW", "DUE_DILIGENCE", "CHANGES_REQUESTED", "APPROVED", "CONDITIONALLY_APPROVED", "REJECTED"] as const;
const REVIEWABLE_STATUSES = ["SUBMITTED", "DOCUMENTS_REQUIRED", "UNDER_REVIEW", "DUE_DILIGENCE", "CHANGES_REQUESTED", "CONDITIONALLY_APPROVED"];
/** Decisions that close the application and release the one-active-application key. */
const CLOSING_DECISIONS = ["APPROVED", "REJECTED"];

export async function reviewPartnershipApplication(formData: FormData) {
  const base = await requirePermission("partnership.application.review");
  function back(status: string, message?: string): never {
    redirect(`/admin/partnerships/applications/${encodeURIComponent(String(formData.get("id") ?? ""))}?status=${status}${message ? `&message=${encodeURIComponent(message)}` : ""}`);
  }
  const parsedDecision = z
    .object({
      id: z.string().uuid(),
      status: z.enum(DECISION_STATUSES, { message: "Choose a decision." }),
      reason: z.string().trim().max(3000).optional(),
      accountManagerId: z.string().uuid().optional().or(z.literal("")),
      packageTier: z.enum(["SMALL", "MEDIUM", "BIG"]).optional(),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsedDecision.success) back("error", parsedDecision.error.issues[0]?.message ?? "Check the decision details.");
  const decision = parsedDecision.data;
  const approvingDecision = ["APPROVED", "CONDITIONALLY_APPROVED"].includes(decision.status);
  // Approval after a call needs no essay; other decisions tell the applicant what to do.
  if (!approvingDecision && (!decision.reason || decision.reason.length < 3)) back("error", "Tell the applicant what they need to do (at least 3 characters).");
  if (decision.status === "APPROVED" && !decision.packageTier) back("error", "Choose whether this is a small, medium or big business.");
  const data = { ...decision, reason: decision.reason || "Approved after a call with the partner." };
  if (["APPROVED", "CONDITIONALLY_APPROVED"].includes(data.status)) await requirePermission("partnership.application.approve");
  if (data.status === "REJECTED") await requirePermission("partnership.application.reject");
  const app = await prisma.partnershipApplication.findUniqueOrThrow({
    where: { id: data.id },
    include: { applicant: true, partnershipType: true, partnership: true },
  });
  if (!REVIEWABLE_STATUSES.includes(app.status)) back("error", "This application cannot receive that decision.");
  const approving = ["APPROVED", "CONDITIONALLY_APPROVED"].includes(data.status);
  if (approving && !app.partnership) {
    const existing = await prisma.partnership.findFirst({
      where: { userId: app.userId, status: { in: ["APPROVED", "CONDITIONALLY_APPROVED", "SUSPENDED"] } },
      select: { partnerNumber: true },
    });
    if (existing) back("error", `This applicant already has partnership ${existing.partnerNumber}. Manage that partnership instead of approving a second one.`);
  }
  await prisma.$transaction(async (tx) => {
    await tx.partnershipApplication.update({
      where: { id: app.id },
      data: {
        status: data.status,
        reviewerId: base.user.id,
        accountManagerId: data.accountManagerId || null,
        decisionReason: data.reason,
        customerResponseNote: ["DOCUMENTS_REQUIRED", "CHANGES_REQUESTED", "REJECTED", "CONDITIONALLY_APPROVED"].includes(data.status) ? data.reason : null,
        ...(CLOSING_DECISIONS.includes(data.status) ? { activeKey: null } : {}),
      },
    });
    await tx.partnershipStatusHistory.create({
      data: { applicationId: app.id, fromStatus: app.status, toStatus: data.status, actorId: base.user.id, reason: data.reason },
    });
    if (approving) {
      const due = reviewDate(app.partnershipType.reviewFrequencyMonths);
      const partnership = app.partnership
        ? await tx.partnership.update({
            where: { id: app.partnership.id },
            data: { status: data.status, accountManagerId: data.accountManagerId || null, reviewDate: due, renewalDate: due, ...(data.packageTier ? { packageTier: data.packageTier } : {}) },
          })
        : await tx.partnership.create({
            data: {
              partnerNumber: partnerNumber(),
              userId: app.userId,
              partnershipTypeId: app.partnershipTypeId,
              sourceApplicationId: app.id,
              status: data.status,
              accountManagerId: data.accountManagerId || null,
              approvedAt: new Date(),
              reviewDate: due,
              renewalDate: due,
              packageTier: data.packageTier ?? null,
            },
          });
      await tx.partnershipStatusHistory.create({
        data: { partnershipId: partnership.id, fromStatus: app.partnership?.status ?? null, toStatus: data.status, actorId: base.user.id, reason: data.reason },
      });
      // One open annual review per partnership: moving from conditional to full
      // approval must not schedule a duplicate review.
      const openReview = await tx.partnershipReview.findFirst({ where: { partnershipId: partnership.id, completedAt: null }, select: { id: true } });
      if (openReview) await tx.partnershipReview.update({ where: { id: openReview.id }, data: { dueAt: due } });
      else await tx.partnershipReview.create({ data: { partnershipId: partnership.id, reviewType: "ANNUAL_REVIEW", dueAt: due } });
    }
    await tx.auditLog.create({
      data: {
        actorId: base.user.id,
        action: `partnership.application.${data.status.toLowerCase()}`,
        entityType: "PartnershipApplication",
        entityId: app.id,
        before: { status: app.status },
        after: { status: data.status, reason: data.reason },
      },
    });
  });
  // Notify only after the decision is committed, so an applicant is never told
  // about a decision that rolled back.
  try {
    await enqueueEmail(
      emailTemplates.partnershipApplication(app.applicant.email, app.applicant.name ?? "Customer", app.applicationNumber, data.status, data.reason),
      app.userId,
    );
  } catch (error) {
    console.error("Partnership decision saved; applicant notification failed.", error);
  }
  // Approving sends the standard agreement straight away, so the partner can sign on screen.
  let agreementSent = false;
  if (approving) {
    try {
      const partnership = await prisma.partnership.findUnique({ where: { sourceApplicationId: app.id }, select: { id: true } });
      if (partnership) agreementSent = await issuePartnerAgreement({ partnershipId: partnership.id, actorId: base.user.id });
    } catch (error) {
      console.error("Partner approved; agreement could not be issued automatically.", error);
    }
  }
  revalidatePath(`/admin/partnerships/applications/${app.id}`);
  revalidatePath("/admin/partnerships");
  back(approving ? (agreementSent ? "approved" : "approved-no-agreement") : "decided");
}

export async function changePartnershipStatus(formData: FormData) {
  const ctx = await requirePermission("partnership.partner.manage");
  function backTo(state: string, message?: string): never {
    redirect(`/admin/partnerships/partners/${encodeURIComponent(String(formData.get("id") ?? ""))}?status=${state}${message ? `&message=${encodeURIComponent(message)}` : ""}#access`);
  }
  const parsedStatus = z
    .object({ id: z.string().uuid(), status: z.enum(["APPROVED", "SUSPENDED", "TERMINATED"]), reason: z.string().trim().min(3, "Give a reason of at least 3 characters.").max(2000) })
    .safeParse(Object.fromEntries(formData));
  if (!parsedStatus.success) backTo("error", parsedStatus.error.issues[0]?.message);
  const { id, status, reason } = parsedStatus.data;
  if (status === "SUSPENDED") await requirePermission("partnership.partner.suspend");
  const partner = await prisma.partnership.findUniqueOrThrow({ where: { id }, include: { owner: true } });
  if (partner.status === status) backTo("error", `The partnership is already ${status.toLowerCase()}.`);
  if (partner.status === "TERMINATED") backTo("error", "A terminated partnership cannot be changed. Register a new partnership instead.");
  await prisma.$transaction([
    prisma.partnership.update({
      where: { id },
      data: {
        status,
        suspendedAt: status === "SUSPENDED" ? new Date() : null,
        terminatedAt: status === "TERMINATED" ? new Date() : null,
      },
    }),
    prisma.partnershipStatusHistory.create({
      data: { partnershipId: id, fromStatus: partner.status, toStatus: status, actorId: ctx.user.id, reason },
    }),
    prisma.auditLog.create({
      data: {
        actorId: ctx.user.id,
        action: `partnership.${status.toLowerCase()}`,
        entityType: "Partnership",
        entityId: id,
        before: { status: partner.status },
        after: { status, reason },
      },
    }),
  ]);
  try {
    await enqueueEmail(
      emailTemplates.partnershipApplication(partner.owner.email, partner.owner.name ?? "Partner", partner.partnerNumber, status, reason),
      partner.userId,
    );
  } catch (error) {
    console.error("Partnership status saved; partner notification failed.", error);
  }
  revalidatePath("/admin/partnerships/partners");
  revalidatePath(`/admin/partnerships/partners/${id}`);
  backTo("status-changed");
}

export type PartnerRequestFormState = { error?: string; fieldErrors?: Record<string, string> };

const requestFieldLabels: Record<string, string> = {
  type: "Choose a request type.",
  urgency: "Choose an urgency.",
  title: "Enter a request title of at least 4 characters.",
  description: "Describe the product and requirements (at least 10 characters).",
  quantity: "Enter a whole-number quantity between 1 and 10,000.",
  targetPrice: "Enter a target price greater than zero, or leave it blank.",
  requiredMargin: "Enter a margin between 0 and 100%, or leave it blank.",
  requiredDate: "Enter a valid required date, or leave it blank.",
};

export async function createPartnerRequest(_previous: PartnerRequestFormState, formData: FormData): Promise<PartnerRequestFormState> {
  const ctx = await requireUser();
  // Blank optional inputs arrive as "" and must be treated as "not provided".
  const raw = Object.fromEntries([...formData.entries()].filter(([, value]) => typeof value !== "string" || value.trim() !== ""));
  const parsed = requestSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "");
      if (key && !fieldErrors[key]) fieldErrors[key] = requestFieldLabels[key] ?? issue.message;
    }
    return { error: "Please correct the highlighted fields.", fieldErrors };
  }
  const data = parsed.data;
  if (data.requiredDate && data.requiredDate.getTime() < Date.now() - 24 * 60 * 60 * 1000) {
    return { error: "Please correct the highlighted fields.", fieldErrors: { requiredDate: "The required date cannot be in the past." } };
  }
  const partner = await prisma.partnership.findFirst({
    where: { userId: ctx.user.id, status: { in: ["APPROVED", "CONDITIONALLY_APPROVED"] } },
    orderBy: { createdAt: "desc" },
  });
  if (!partner) return { error: "Approved partner access is required to submit product requests." };
  const product = data.sku ? await prisma.product.findFirst({ where: { sku: data.sku }, select: { id: true, name: true } }) : null;
  let request: { id: string; requestNumber: string };
  try {
    request = await prisma.partnerRequest.create({
      data: {
        requestNumber: partnerRequestNumber(),
        partnershipId: partner.id,
        type: data.type,
        status: "SUBMITTED",
        urgency: data.urgency,
        title: data.title,
        description: data.description,
        marketplace: data.marketplace || null,
        targetPrice: data.targetPrice,
        requiredMargin: data.requiredMargin,
        deliveryLocation: data.deliveryLocation || null,
        requiredDate: data.requiredDate,
        recurringSchedule: data.recurringSchedule || null,
        customerNote: data.customerNote || null,
        submittedAt: new Date(),
        items: {
          create: {
            productId: product?.id ?? null,
            sku: data.sku || null,
            description: product?.name ?? data.title,
            quantity: data.quantity,
            notes: data.description.slice(0, 1000),
          },
        },
        activities: { create: { actorId: ctx.user.id, action: "SUBMITTED", publicNote: "Request submitted to Innozanzi." } },
      },
      select: { id: true, requestNumber: true },
    });
  } catch (error) {
    console.error("Unable to create partner request", error);
    return { error: "We could not submit your request. Please try again." };
  }
  try {
    await Promise.all([
      enqueueEmail(emailTemplates.partnerRequestUpdate(ctx.user.email, request.requestNumber, "SUBMITTED"), ctx.user.id),
      sendStaffEmail(
        "PARTNERSHIP_APPLICATION",
        emailTemplates.partnerRequestAdminAlert(request.requestNumber, ctx.user.name ?? ctx.user.email, data.title),
      ),
    ]);
  } catch (error) {
    console.error("Partner request saved; notification failed.", error);
  }
  redirect(`/account/partner/requests/${request.id}?submitted=1`);
}
