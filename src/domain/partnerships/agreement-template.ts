/**
 * Standard Innozanzi sales partner agreement. Issued automatically when a
 * partner is approved and signed electronically in the Partner workspace.
 * Have it reviewed by a legal adviser before relying on it.
 */
export function standardAgreementBody(name: string, type: string) {
  return `INNOZANZI SALES PARTNER AGREEMENT

This agreement is between Innozanzi (Pty) Ltd ("Innozanzi", "we", "us") and ${name} ("the Partner", "you") for the ${type} programme. It is binding from the moment both parties have signed it.

1. YOUR APPOINTMENT
1.1 We appoint you as a non-exclusive, independent sales partner to resell the Innozanzi packages made available to you in your Partner workspace.
1.2 You are not an employee, agent or representative of Innozanzi. You may not sign contracts, make promises or accept liability on our behalf.

2. PACKAGES AND PRICES
2.1 You buy packages from Innozanzi at the partner price shown in your Partner workspace and pay for them in full before they are released to you.
2.2 Each package has an agreed selling price. You must sell every package at exactly that agreed selling price. You may not sell at a lower price, charge a higher price, add hidden fees, or split, change or re-bundle a package and sell it as an Innozanzi package, unless we have agreed to it in writing.
2.3 Prices can change when supplier costs change. The prices that apply are the ones shown when you place your order.
2.4 Ownership of the goods passes to you once we have received full payment.

3. OUR NAME AND REPUTATION
3.1 You may use the Innozanzi name and logo only to sell our packages, and only in the form we approve.
3.2 You may not do or say anything that damages, or could reasonably damage, the name, reputation or goodwill of Innozanzi. This includes misleading advertising, false claims about products, warranties, delivery or prices, rude or abusive behaviour towards clients, and offensive or misleading posts on social media.
3.3 You may not present yourself as Innozanzi, as our employee, or as the manufacturer of any product.
3.4 You may not register or use any business name, domain name or social media account that includes "Innozanzi" or anything confusingly similar.

4. HOW YOU MUST TREAT CLIENTS
4.1 You must deal with clients honestly, fairly and lawfully, including under the Consumer Protection Act 68 of 2008, the Protection of Personal Information Act 4 of 2013 (POPIA) and the Electronic Communications and Transactions Act 25 of 2002.
4.2 You must give clients accurate information about what they are buying and pass on only the manufacturer's warranty. You may not offer any extra warranty or guarantee in Innozanzi's name.
4.3 You must handle client personal information only for the sale, keep it secure, and never sell or misuse it.
4.4 You may not offer or accept bribes or take part in any fraud, money laundering or other unlawful activity.

5. CONFIDENTIALITY
5.1 Our partner prices, costs, supplier details, systems and client information are confidential. You may not share them with anyone, during or after this agreement, unless the law requires it.

6. BREACH, SUSPENSION AND ENDING THE AGREEMENT
6.1 If you break clause 2.2 (agreed selling price), clause 3 (our name and reputation), clause 4 or clause 5, we may suspend your Partner workspace immediately and may end this agreement with immediate effect by written notice (including by email).
6.2 For any other breach, we will give you 7 days to fix it. If it is not fixed, we may end this agreement.
6.3 Either party may end this agreement for any reason on 30 days' written notice.
6.4 When the agreement ends you must immediately stop presenting yourself as an Innozanzi partner and stop using our name and logo. Orders already paid for will still be delivered.
6.5 You are responsible for any loss, damage or claim that Innozanzi suffers because you broke this agreement.

7. LIABILITY
7.1 To the extent the law allows, Innozanzi is not liable for indirect or consequential loss, and our total liability to you is limited to the amount you paid us for the package concerned.

8. GENERAL
8.1 This agreement, together with the prices and package details in your Partner workspace, is the whole agreement between us.
8.2 We may update these terms by issuing a new version for you to sign. Changes apply only once you have signed the new version.
8.3 This agreement is governed by the laws of the Republic of South Africa.

9. ELECTRONIC SIGNATURE
9.1 Both parties agree that signing this agreement electronically in the Innozanzi platform, including by drawing a signature on screen, is a valid signature under the Electronic Communications and Transactions Act 25 of 2002 and binds them as fully as a handwritten signature.
9.2 The platform records the name, signature, date, time and device details of each signature as proof of signing.`;
}

export const STANDARD_AGREEMENT_TITLE = "Innozanzi Sales Partner Agreement";
