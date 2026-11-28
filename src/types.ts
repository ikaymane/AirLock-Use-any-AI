// Shared contract for the whole app. Change with care: UI and core both depend on it.

export type EntityType =
  | 'PERSON'
  | 'EMAIL'
  | 'PHONE'
  | 'IBAN'
  | 'CARD'
  | 'NATIONAL_ID'
  | 'IP'
  | 'SECRET'
  | 'DATE'
  | 'ORG'
  | 'ADDRESS'
  | 'ID'
  | 'MONEY'
  | 'HEALTH'
  | 'POLICY';

export type SpanSource = 'rule' | 'nano' | 'policy' | 'manual';

export interface Span {
  start: number;
  end: number;
  type: EntityType;
  value: string;
  source: SpanSource;
  confidence: number;
}

/** Which detection tier actually ran for a message. */
export type DetectionTier = 'rules' | 'rules+nano';

export type Where = 'device' | 'cloud';

export interface RouterEvent {
  step: 'inspect' | 'seal' | 'gate' | 'pass' | 'restore' | 'check' | 'receipt' | 'queue';
  where: Where;
  reason: string;
  ms: number;
  bytesOut?: number;
}

export interface GateCheck {
  name: string;
  passed: boolean;
  detail: string;
}

export interface GateResult {
  passed: boolean;
  checks: GateCheck[];
  /** Things a second look found that may be sensitive; the user can seal them in one click. */
  suggestions: { text: string; type: EntityType; by: 'rule' | 'nano' }[];
  /** Unmasked values that made a lock fail (on device only: never put in receipts). Lets the UI
   *  highlight and protect them in one click. */
  hits?: { value: string; type: EntityType }[];
}

export interface AnswerFlag {
  kind: 'unrestored' | 'link' | 'instruction' | 'secret' | 'hidden';
  text: string;
  detail: string;
}

/** An image as it may leave: painted over, re-read by the image gate, re-encoded (no metadata). */
export interface OutboundImage {
  mime: string;
  b64: string;
  /** SHA-256 of the exact bytes sent, for the receipt. */
  sha256: string;
  /** Sensitive text still legible on the redacted copy. Must be empty, or nothing is sent. */
  leftover: { text: string; type: EntityType }[];
}

export interface Prepared {
  input: string;
  spans: Span[];
  sealed: string;
  tier: DetectionTier;
  gate: GateResult;
  events: RouterEvent[];
  /** Redacted images sent with the sealed text. */
  images?: OutboundImage[];
}

export interface Receipt {
  id: string;
  time: string;
  tier: DetectionTier;
  counts: Partial<Record<EntityType, number>>;
  outboundPayload: string;
  outboundSha256: string;
  cloudModel: string;
  inferenceSource: string;
  gate: { passed: boolean; checks: GateCheck[] };
  restore: { restored: number; total: number; unrestored: string[] };
  answerFlags: AnswerFlag[];
  prevHash: string;
  /** Set when the answer did not complete: the sealed prompt still left, so it is still recorded. */
  status?: 'stopped' | 'failed';
  /** fingerprint of the device signing key (ECDSA P-256) */
  keyId?: string;
  hash: string;
  /** base64 ECDSA signature over `hash` */
  sig?: string;
}

export interface Turn {
  id: string;
  prepared: Prepared;
  answerSealed?: string;
  answer?: string;
  flags?: AnswerFlag[];
  receipt?: Receipt;
  status: 'draft' | 'sending' | 'done' | 'queued' | 'blocked' | 'error';
  error?: string;
}

export const TYPE_LABEL: Record<EntityType, string> = {
  PERSON: 'Person',
  EMAIL: 'Email',
  PHONE: 'Phone',
  IBAN: 'Bank account',
  CARD: 'Card',
  NATIONAL_ID: 'National ID',
  IP: 'IP address',
  SECRET: 'Secret',
  DATE: 'Date',
  ORG: 'Organization',
  ADDRESS: 'Address',
  ID: 'Reference number',
  MONEY: 'Amount',
  HEALTH: 'Health info',
  POLICY: 'Company term',
};

/** Which security shield each type belongs to. */
export const TYPE_SHIELD: Record<EntityType, 'privacy' | 'secrets' | 'policy'> = {
  PERSON: 'privacy',
  EMAIL: 'privacy',
  PHONE: 'privacy',
  IBAN: 'privacy',
  CARD: 'privacy',
  NATIONAL_ID: 'privacy',
  IP: 'secrets',
  SECRET: 'secrets',
  DATE: 'privacy',
  ORG: 'policy',
  ADDRESS: 'privacy',
  ID: 'privacy',
  MONEY: 'policy',
  HEALTH: 'privacy',
  POLICY: 'policy',
};
