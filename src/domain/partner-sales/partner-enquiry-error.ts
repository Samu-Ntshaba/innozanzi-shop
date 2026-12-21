/** Safe, user-facing error for showcase and enquiry workflows (never contains private data). */
export class PartnerEnquiryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PartnerEnquiryError";
  }
}
