import { detectSync } from './index';
import { describe, expect, it } from 'vitest';
import { detectFields } from './fields';

const f = (t: string, amounts = false) => detectFields(t, { amounts }).map((s) => `${s.type}:${s.value}`);

describe('labelled fields', () => {
  it('reads form lines', () => {
    const t = f('Patient: Ana de la Cruz\nMRN: QX-48213\nUsername: tw_lena882\nPassport No: 2XK 448120\nHome address: 9 Quai des Brumes, 44000 Nantes\nDate of birth: 03/07/1981');
    expect(t).toEqual(
      expect.arrayContaining(['PERSON:Ana de la Cruz', 'ID:QX-48213', 'ID:tw_lena882', 'NATIONAL_ID:2XK 448120', 'ADDRESS:9 Quai des Brumes, 44000 Nantes', 'DATE:03/07/1981']),
    );
  });

  it('reads JSON, attributes and XML', () => {
    const t = f('{"first_name": "Odile", "employee_id": "Kc-66154", "pin": "8812"} <User userName="marco_77" /> <lastName>Vasquez</lastName>');
    expect(t).toEqual(expect.arrayContaining(['PERSON:Odile', 'ID:Kc-66154', 'SECRET:8812', 'ID:marco_77', 'PERSON:Vasquez']));
  });

  it('leaves headings, chat lines, placeholders and counts alone', () => {
    expect(f('Applicant: Information\nName: [Your Name]\nCustomer: Thank you for your help\nNumber of employees: 2500\nPassword: Required\npass: build succeeded\nStatus: Active\nCity: Lyon')).toEqual([]);
  });

  it('amounts only when asked, and never as an account number', () => {
    expect(f('Account balance: $5,600')).toEqual([]);
    expect(f('Account balance: $5,600', true)).toEqual(['MONEY:$5,600']);
  });

  it('ignores times, URLs and operators', () => {
    expect(f('Meeting at 10:30, see https://example.com/a?page=2, if (a == b) x => y')).toEqual([]);
  });
});

describe('a label says company, the words say person', () => {
  const types = (x: string) => detectSync(x, { policy: null }).map((s) => `${s.type}:${s.value}`);
  it('first and last name: a person, whose email follows', () => {
    expect(types('Client: Julien Moreau')).toContain('PERSON:Julien Moreau');
    for (const x of ['Acme Corp', 'Julien Moreau Consulting', 'Morgan Stanley', 'Lakeside Family Clinic']) expect(types(`Client: ${x}`).join()).not.toContain(`PERSON:${x}`);
  });
});
