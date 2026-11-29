import { describe, expect, it } from 'vitest';
import { composePrompt, decodeText, readAttachment, MAX_FILE_BYTES } from './attachments';
import { AirlockSession, type CloudPort } from './pipeline';

const file = (name: string, body: string, type = '') => new File([body], name, { type });
const cloud: CloudPort = { configured: () => true, model: 'mock', chat: async (_h, s) => ({ text: s, source: 'mock' }) };

describe('attachments', () => {
  it('reads text files and refuses the rest with a reason', async () => {
    const ok = await readAttachment(file('staff.csv', 'name,email\nOdile Marchand,odile@x.fr\n'));
    expect(ok.ok && ok.file.text).toBe('name,email\nOdile Marchand,odile@x.fr\n');
    for (const [name, type] of [['photo.png', 'image/png'], ['cv.pdf', 'application/pdf'], ['cv.docx', ''], ['cv.doc', ''], ['run.exe', '']])
      expect((await readAttachment(file(name, 'x', type))).ok).toBe(false);
    expect((await readAttachment(file('big.txt', 'a'.repeat(MAX_FILE_BYTES + 1)))).ok).toBe(false);
    expect((await readAttachment(file('empty.txt', '  \n'))).ok).toBe(false);
  });

  it('rejects renamed binaries, reads Windows-1252 exports', () => {
    expect(decodeText(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0x01]))).toBeNull();
    // "Réf;Montant" in Windows-1252
    expect(decodeText(new Uint8Array([0x52, 0xe9, 0x66, 0x3b, 0x4d]))).toBe('Réf;M');
  });

  it('never sends the file name, and the file content is sealed like typed text', async () => {
    const prompt = composePrompt('Summarise this export', [{ ext: 'csv', text: 'full_name,email,iban\nOdile Marchand,odile@marchand.fr,FR76 3000 6000 0112 3456 7890 189\n' }]);
    expect(prompt).toContain('--- file-1.csv ---');
    const s = new AirlockSession(cloud, false);
    const p = await s.prepare(prompt, { useNano: false, policy: null });
    expect(p.gate.passed).toBe(true);
    for (const real of ['Odile Marchand', 'odile@marchand.fr', 'FR76 3000 6000 0112 3456 7890 189']) expect(p.sealed).not.toContain(real);
    expect(s.vault.restore(p.sealed).text).toBe(prompt);
  });
});
