"use server";

import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission, requireUser } from "@/domain/auth/session";
import { prisma } from "@/lib/prisma";
import { createSupabaseAdmin } from "@/lib/supabase";
import { enqueueEmail } from "@/integrations/email/outbox";
import { emailTemplates } from "@/integrations/email/templates";
import { canActivateAgreement, canChangeAgreement } from "@/domain/partnerships/agreement-rules";
import { commercialPdf } from "@/domain/documents/commercial-pdf";
import { getDocumentBranding } from "@/domain/documents/branding";
import { initialsFrom, issuePartnerAgreement, validSignatureImage } from "@/domain/partnerships/agreement-service";
import { sendStaffEmail } from "@/domain/notifications/role-email";

const agreementInput=z.object({partnershipId:z.string().uuid(),title:z.string().trim().min(5).max(200),body:z.string().trim().min(100).max(100_000),expiresAt:z.coerce.date().optional()});
const signatureInput=z.object({agreementId:z.string().uuid(),legalName:z.string().trim().min(2).max(160),initials:z.string().trim().min(1).max(12),signatureText:z.string().trim().min(2).max(160),consent:z.literal("on")});
const reference=()=>`AGR-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0,4).toUpperCase()}`;

async function savePartnershipAgreementDraftImpl(formData:FormData){
  const ctx=await requirePermission("partnership.partner.manage"),data=agreementInput.parse(Object.fromEntries(formData));
  const partner=await prisma.partnership.findUniqueOrThrow({where:{id:data.partnershipId},include:{agreement:{include:{versions:{orderBy:{version:"desc"},take:1}}},commercialTerms:true}});
  if(partner.agreement&&partner.agreement.status!=="DRAFT")throw new Error("Issued agreements cannot be edited. Create an amendment or renewal.");
  const version=(partner.agreement?.versions[0]?.version??0)+1;
  await prisma.$transaction(async tx=>{
    const agreement=partner.agreement??await tx.partnershipAgreement.create({data:{partnershipId:partner.id,agreementNumber:reference(),expiresAt:data.expiresAt}});
    await tx.partnershipAgreementVersion.create({data:{agreementId:agreement.id,version,title:data.title,body:data.body,createdById:ctx.user.id,termsSnapshot:partner.commercialTerms.map(term=>({type:term.type,title:term.title,value:term.value}))}});
    await tx.partnershipAgreement.update({where:{id:agreement.id},data:{currentVersion:version,expiresAt:data.expiresAt}});
    await tx.auditLog.create({data:{actorId:ctx.user.id,action:"partnership.agreement.draft",entityType:"PartnershipAgreement",entityId:agreement.id,after:{version,title:data.title}}});
  });
  revalidatePath(`/admin/partnerships/partners/${partner.id}`);
}

async function issuePartnershipAgreementImpl(formData:FormData){
  const ctx=await requirePermission("partnership.partner.manage"),agreementId=z.string().uuid().parse(formData.get("agreementId"));
  const agreement=await prisma.partnershipAgreement.findUniqueOrThrow({where:{id:agreementId},include:{partnership:{include:{owner:true}},versions:{where:{issuedAt:null},orderBy:{version:"desc"},take:1}}});
  const version=agreement.versions[0];if(agreement.status!=="DRAFT"||!version)throw new Error("Only the latest draft agreement can be issued.");
  await prisma.$transaction([
    prisma.partnershipAgreement.update({where:{id:agreement.id},data:{status:"AWAITING_PARTNER_SIGNATURE"}}),
    prisma.partnershipAgreementVersion.update({where:{id:version.id},data:{issuedAt:new Date()}}),
    prisma.auditLog.create({data:{actorId:ctx.user.id,action:"partnership.agreement.issue",entityType:"PartnershipAgreement",entityId:agreement.id,after:{version:version.version}}}),
  ]);
  // Email only after the agreement is actually issued.
  await enqueueEmail(emailTemplates.partnershipApplication(agreement.partnership.owner.email,agreement.partnership.owner.name??"Partner",agreement.agreementNumber,"AWAITING PARTNER SIGNATURE","Please review, initial and sign the agreement in your Partner Workspace."),agreement.partnership.owner.id);
  revalidatePath(`/admin/partnerships/partners/${agreement.partnershipId}`);
}

async function signatureMetadata(){
  const values=await headers();return{ipAddress:(values.get("x-forwarded-for")??"").split(",")[0]?.trim()||null,userAgent:values.get("user-agent")};
}

export async function signPartnershipAgreementAsPartner(formData:FormData){
  const ctx=await requireUser();
  function back(status:string,message?:string):never{redirect(`/account/partner/agreement?status=${status}${message?`&message=${encodeURIComponent(message)}`:""}`);}
  const parsed=z.object({agreementId:z.string().uuid(),legalName:z.string().trim().min(2,"Enter your full legal name.").max(160),consent:z.literal("on",{message:"Tick the box to confirm you agree to the terms."})}).safeParse(Object.fromEntries(formData));
  if(!parsed.success)back("error",parsed.error.issues[0]?.message);
  const data=parsed.data;
  const signatureEntry=formData.get("signatureImage");
  if(!validSignatureImage(signatureEntry))back("error","Draw your signature in the box before signing.");
  const signatureImage:string=signatureEntry;
  const agreement=await prisma.partnershipAgreement.findFirst({where:{id:data.agreementId,status:"AWAITING_PARTNER_SIGNATURE",partnership:{userId:ctx.user.id}},include:{versions:{orderBy:{version:"desc"},take:1},partnership:{select:{id:true,partnerNumber:true}}}});
  if(!agreement?.versions[0])back("error","This agreement is not waiting for your signature.");
  const metadata=await signatureMetadata();
  await prisma.$transaction([
    prisma.partnershipAgreementSignature.create({data:{agreementId:agreement.id,versionId:agreement.versions[0].id,signerId:ctx.user.id,signerRole:"PARTNER",legalName:data.legalName,initials:initialsFrom(data.legalName),signatureText:data.legalName,signatureImage,consentText:"I have read and agree to be bound by this version of the Innozanzi Sales Partner Agreement, and I sign it electronically.",...metadata}}),
    prisma.partnershipAgreement.update({where:{id:agreement.id},data:{status:"AWAITING_INTERNAL_SIGNATURE"}}),
    prisma.auditLog.create({data:{actorId:ctx.user.id,action:"partnership.agreement.partner-sign",entityType:"PartnershipAgreement",entityId:agreement.id,after:{version:agreement.versions[0].version,legalName:data.legalName,drawnSignature:true}}}),
  ]);
  try{
    await sendStaffEmail("PARTNERSHIP_APPLICATION",emailTemplates.partnerSignedAlert(agreement.partnership.partnerNumber,data.legalName,`/admin/partnerships/partners/${agreement.partnership.id}/agreement`));
  }catch(error){console.error("Partner signed; staff notification failed.",error);}
  revalidatePath("/account/partner");
  back("signed");
}

async function signPartnershipAgreementInternallyImpl(formData:FormData){
  const ctx=await requirePermission("partnership.application.approve"),data=signatureInput.parse(Object.fromEntries(formData));
  const agreement=await prisma.partnershipAgreement.findFirst({where:{id:data.agreementId,status:"AWAITING_INTERNAL_SIGNATURE"},include:{versions:{orderBy:{version:"desc"},take:1},partnership:{include:{owner:true}},signatures:true}});
  if(!agreement?.versions[0])throw new Error("Agreement version not found.");
  const prospective=[...agreement.signatures,{versionId:agreement.versions[0].id,signerRole:"INNOZANZI"}];
  if(!canActivateAgreement(prospective,agreement.versions[0].id))throw new Error("The partner must sign this exact agreement version first.");
  const metadata=await signatureMetadata(),now=new Date(),partnerSignature=agreement.signatures.find(item=>item.versionId===agreement.versions[0].id&&item.signerRole==="PARTNER")!;
  const branding=await getDocumentBranding();
  const pdf=commercialPdf({title:"SIGNED PARTNERSHIP AGREEMENT",number:agreement.agreementNumber,customer:agreement.partnership.owner.name??agreement.partnership.owner.email,email:agreement.partnership.owner.email,issueDate:now,dueDate:agreement.expiresAt??undefined,lines:[],notes:`${agreement.versions[0].body}\n\nSIGNATURES\nPartner: ${partnerSignature.legalName} (${partnerSignature.initials}) — signed ${partnerSignature.signedAt.toLocaleString("en-ZA")}${partnerSignature.signatureImage?" with a drawn electronic signature held on record":""}\nInnozanzi: ${data.legalName} (${data.initials.toUpperCase()}) — signed ${now.toLocaleString("en-ZA")}\n\nBoth signatures apply to version ${agreement.versions[0].version}.`},branding);
  await prisma.$transaction([
    prisma.partnershipAgreementSignature.create({data:{agreementId:agreement.id,versionId:agreement.versions[0].id,signerId:ctx.user.id,signerRole:"INNOZANZI",legalName:data.legalName,initials:data.initials.toUpperCase(),signatureText:data.signatureText,consentText:"I am authorised to sign this agreement for Innozanzi and approve this exact version.",...metadata}}),
    prisma.partnershipAgreement.update({where:{id:agreement.id},data:{status:"ACTIVE",activatedAt:now,effectiveAt:now}}),
    prisma.partnershipAgreementVersion.update({where:{id:agreement.versions[0].id},data:{pdfContent:Uint8Array.from(pdf),pdfFilename:`${agreement.agreementNumber}-signed-v${agreement.versions[0].version}.pdf`}}),
    prisma.partnership.update({where:{id:agreement.partnershipId},data:{status:"APPROVED"}}),
    prisma.auditLog.create({data:{actorId:ctx.user.id,action:"partnership.agreement.internal-sign",entityType:"PartnershipAgreement",entityId:agreement.id,after:{version:agreement.versions[0].version,activatedAt:now.toISOString()}}}),
  ]);
  await enqueueEmail(emailTemplates.partnershipApplication(agreement.partnership.owner.email,agreement.partnership.owner.name??"Partner",agreement.agreementNumber,"ACTIVE","Welcome aboard! Your agreement is active and your partner packages are now open in your Partner workspace."),agreement.partnership.owner.id);
  revalidatePath(`/admin/partnerships/partners/${agreement.partnershipId}`);
}

export async function createPartnershipChange(formData:FormData){
  const ctx=await requirePermission("partnership.partner.manage");
  const data=z.object({agreementId:z.string().uuid(),type:z.enum(["AMENDMENT","RENEWAL"]),reason:z.string().trim().min(10).max(3000),proposedBody:z.string().trim().min(100).max(100_000),newExpiryAt:z.coerce.date().optional()}).parse(Object.fromEntries(formData));
  const agreement=await prisma.partnershipAgreement.findUniqueOrThrow({where:{id:data.agreementId}});
  if(!canChangeAgreement(agreement.status))throw new Error("Only an active agreement can be amended or renewed.");
  await prisma.partnershipChange.create({data:{partnershipId:agreement.partnershipId,agreementId:agreement.id,type:data.type,status:"PROPOSED",reason:data.reason,proposedBody:data.proposedBody,newExpiryAt:data.newExpiryAt,requestedById:ctx.user.id}});
  await prisma.auditLog.create({data:{actorId:ctx.user.id,action:`partnership.${data.type.toLowerCase()}.propose`,entityType:"PartnershipAgreement",entityId:agreement.id,after:{reason:data.reason,newExpiryAt:data.newExpiryAt?.toISOString()}}});
  revalidatePath(`/admin/partnerships/partners/${agreement.partnershipId}`);
}

export async function approvePartnershipChange(formData:FormData){
  const ctx=await requirePermission("partnership.application.approve"),id=z.string().uuid().parse(formData.get("id"));
  const change=await prisma.partnershipChange.findUniqueOrThrow({where:{id},include:{agreement:{include:{partnership:{include:{commercialTerms:true}}}}}});
  if(change.status!=="PROPOSED"||!change.proposedBody)throw new Error("This change is not awaiting approval.");
  await prisma.$transaction(async tx=>{
    const version=change.agreement.currentVersion+1;
    const created=await tx.partnershipAgreementVersion.create({data:{agreementId:change.agreementId,version,title:`${change.type==="RENEWAL"?"Renewed":"Amended"} partnership agreement`,body:change.proposedBody!,createdById:ctx.user.id,issuedAt:new Date(),termsSnapshot:change.agreement.partnership.commercialTerms.map(term=>({type:term.type,title:term.title,value:term.value}))}});
    await tx.partnershipAgreementSignature.deleteMany({where:{agreementId:change.agreementId}});
    await tx.partnershipAgreement.update({where:{id:change.agreementId},data:{currentVersion:version,status:"AWAITING_PARTNER_SIGNATURE",expiresAt:change.newExpiryAt}});
    await tx.partnershipChange.update({where:{id},data:{status:"AWAITING_SIGNATURES",approvedById:ctx.user.id,approvedAt:new Date(),resultingVersionId:created.id}});
    await tx.auditLog.create({data:{actorId:ctx.user.id,action:`partnership.${change.type.toLowerCase()}.approve`,entityType:"PartnershipChange",entityId:id,after:{version}}});
  });
  revalidatePath(`/admin/partnerships/partners/${change.partnershipId}`);
}

export async function uploadOfflineSignedAgreement(formData:FormData){
  const ctx=await requirePermission("partnership.document.review");
  const changeId=z.string().uuid().parse(formData.get("changeId")),file=formData.get("file");
  if(!(file instanceof File)||!file.size||file.size>20*1024*1024||file.type!=="application/pdf")throw new Error("Upload a signed PDF smaller than 20 MB.");
  const change=await prisma.partnershipChange.findUniqueOrThrow({where:{id:changeId},include:{agreement:true}});
  if(!["PROPOSED","AWAITING_SIGNATURES"].includes(change.status))throw new Error("This change cannot accept a signed agreement.");
  const bucket=process.env.SUPABASE_PRIVATE_BUCKET??"private-documents",path=`partnerships/${change.partnershipId}/signed/${randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g,"-")}`,storage=createSupabaseAdmin();
  const uploaded=await storage.storage.from(bucket).upload(path,file,{contentType:file.type});if(uploaded.error)throw uploaded.error;
  try{await prisma.$transaction(async tx=>{const document=await tx.uploadedDocument.create({data:{bucket,path,originalName:file.name,mimeType:file.type,size:file.size,isPrivate:true}});await tx.partnershipChange.update({where:{id:change.id},data:{status:"COMPLETED_OFFLINE",approvedById:ctx.user.id,approvedAt:new Date(),effectiveAt:new Date(),offlineSignedDocumentId:document.id}});await tx.partnershipAgreement.update({where:{id:change.agreementId},data:{status:"ACTIVE",effectiveAt:new Date(),expiresAt:change.newExpiryAt??change.agreement.expiresAt}});await tx.auditLog.create({data:{actorId:ctx.user.id,action:"partnership.agreement.offline-upload",entityType:"PartnershipChange",entityId:change.id,after:{documentId:document.id,originalName:file.name}}})})}catch(error){await storage.storage.from(bucket).remove([path]);throw error}
  revalidatePath(`/admin/partnerships/partners/${change.partnershipId}`);
}

function isNextControlFlow(error: unknown) {
  return typeof error === "object" && error !== null && "digest" in error && typeof (error as { digest?: unknown }).digest === "string" && (error as { digest: string }).digest.startsWith("NEXT_");
}

function agreementErrorMessage(error: unknown) {
  if (error instanceof z.ZodError) {
    const field = String(error.issues[0]?.path[0] ?? "");
    const labels: Record<string, string> = {
      title: "Give the agreement a title of at least 5 characters.",
      body: "The agreement wording must be at least 100 characters.",
      legalName: "Enter the signer's full legal name.",
      initials: "Enter the signer's initials.",
      signatureText: "Type the signer's full name as the signature.",
      consent: "Tick the box to confirm you are authorised to sign.",
      expiresAt: "Choose a valid expiry date.",
    };
    return labels[field] ?? "Check the details and try again.";
  }
  return error instanceof Error ? error.message : "The agreement could not be updated.";
}

async function partnershipIdFor(formData: FormData) {
  const direct = String(formData.get("partnershipId") ?? "");
  if (direct) return direct;
  const agreementId = String(formData.get("agreementId") ?? "");
  if (!agreementId) return null;
  return (await prisma.partnershipAgreement.findUnique({ where: { id: agreementId }, select: { partnershipId: true } }))?.partnershipId ?? null;
}

async function withAgreementFeedback(formData: FormData, success: string, run: (formData: FormData) => Promise<void>) {
  const partnershipId = await partnershipIdFor(formData);
  const page = partnershipId ? `/admin/partnerships/partners/${partnershipId}/agreement` : "/admin/partnerships/partners";
  try {
    await run(formData);
  } catch (error) {
    if (isNextControlFlow(error)) throw error;
    redirect(`${page}?status=error&message=${encodeURIComponent(agreementErrorMessage(error))}`);
  }
  revalidatePath(page);
  redirect(`${page}?status=${success}`);
}

export async function savePartnershipAgreementDraft(formData: FormData) {
  await withAgreementFeedback(formData, "draft", savePartnershipAgreementDraftImpl);
}

export async function issuePartnershipAgreement(formData: FormData) {
  await withAgreementFeedback(formData, "sent", issuePartnershipAgreementImpl);
}

export async function signPartnershipAgreementInternally(formData: FormData) {
  await withAgreementFeedback(formData, "active", signPartnershipAgreementInternallyImpl);
}

/**
 * One click: save the standard (or edited) wording as the next draft version
 * and issue it for the partner's signature.
 */
export async function sendPartnershipAgreement(formData: FormData) {
  await withAgreementFeedback(formData, "sent", async (data) => {
    const ctx = await requirePermission("partnership.partner.manage");
    const partnershipId = z.string().uuid().parse(data.get("partnershipId"));
    const expires = String(data.get("expiresAt") ?? "");
    const issued = await issuePartnerAgreement({
      partnershipId,
      actorId: ctx.user.id,
      title: String(data.get("title") ?? ""),
      body: String(data.get("body") ?? ""),
      expiresAt: expires ? new Date(expires) : null,
    });
    if (!issued) throw new Error("An agreement has already been sent. Use an amendment or renewal to change it.");
  });
}

/** One click: Innozanzi accepts the partner's signed agreement, signing as the logged-in admin. */
export async function acceptPartnerAgreement(formData: FormData) {
  await withAgreementFeedback(formData, "active", async (data) => {
    const ctx = await requirePermission("partnership.application.approve");
    const name = ctx.user.name?.trim() || ctx.user.email;
    const sign = new FormData();
    sign.set("agreementId", String(data.get("agreementId") ?? ""));
    sign.set("legalName", name);
    sign.set("initials", initialsFrom(name));
    sign.set("signatureText", name);
    sign.set("consent", "on");
    await signPartnershipAgreementInternallyImpl(sign);
  });
}
