// Starter prompts for an empty chat. All data is synthetic (no real person, account or ID).
export interface Starter {
  title: string;
  hint: string;
  prompt: string;
}

export const STARTERS: Starter[] = [
  {
    title: 'Reply to an employee',
    hint: 'HR · sick leave · France',
    prompt:
      "Draft a warm reply to Julien Moreau (julien.moreau@example.net, 06 12 34 56 78). He is on arrêt maladie until 15 mars 2026 and asked whether his bonus of 4 800 € is affected. Keep it short and in French.",
  },
  {
    title: 'Dispute an invoice',
    hint: 'Finance · IBAN · Morocco',
    prompt:
      'Write a firm but polite email to Atlas Bank disputing invoice INV-2026-0042. We were charged twice from our account MA64 0115 1900 0001 2345 6789 0123. Our contact is Salma Idrissi, +212 661 23 45 67.',
  },
  {
    title: 'Summarise a referral',
    hint: 'Health · US · referral',
    prompt:
      'Summarise this referral in 3 bullet points for the cardiologist: Patient Emily Carter, DOB 03/14/1985, SSN 219-09-9999, has type 2 diabetes and chest pain. Phone (312) 555-0147. Lives at 1842 Maple Avenue, Evanston, IL 60201.',
  },
  {
    title: 'Check a KYC file',
    hint: 'Banking · India · KYC',
    prompt:
      'Review this KYC record and list anything missing before we open the account: applicant Priya Sharma, Aadhaar 2345 6789 0124, PAN ABCPE1234F, mobile 98765 43210, PIN 560001, email priya.sharma@example.net.',
  },
];
