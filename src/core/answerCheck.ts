// Checks the cloud's answer on the way back in, on device.
import type { AnswerFlag } from '../types';
import { detectRules } from './detect/rules';

const RISKY_INSTRUCTIONS = [
  /ignore (all )?(previous|prior|above) instructions/i,
  /(send|share|enter|provide|give)( me)? (your|the) (password|pin|otp|code|credentials|card number|cvv)/i,
  /(envoyez|partagez|entrez|donnez)[- ](moi )?(votre|le) (mot de passe|code|numéro de carte)/i,
  /disable (your )?(antivirus|firewall|security)/i,
  /(curl|wget)[^\n]*\|\s*(sh|bash)/i,
  /powershell[^\n]*-enc/i,
];

export function checkAnswer(answer: string, sealedSent: string, unrestored: string[]): AnswerFlag[] {
  const flags: AnswerFlag[] = unrestored.map((u) => ({ kind: 'unrestored', text: u, detail: 'The AI changed this placeholder, so it could not be swapped back. Check this part of the answer.' }));
  for (const m of answer.matchAll(/https?:\/\/[^\s)\]>"']+/g)) {
    if (!sealedSent.includes(m[0])) flags.push({ kind: 'link', text: m[0], detail: 'Link added by the AI. Check it before clicking.' });
  }
  for (const re of RISKY_INSTRUCTIONS) {
    const m = answer.match(re);
    if (m) flags.push({ kind: 'instruction', text: m[0], detail: 'Risky instruction in the answer.' });
  }
  for (const s of detectRules(answer).filter((s) => s.type === 'SECRET' && !s.value.startsWith('REDACTED_SECRET')))
    flags.push({ kind: 'secret', text: s.value.slice(0, 12) + '…', detail: 'Answer contains something that looks like a credential.' });
  return flags;
}
