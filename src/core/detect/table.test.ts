import { describe, expect, it } from 'vitest';
import { detectTables } from './table';

const t = (s: string, amounts = false) => detectTables(s, { amounts }).map((x) => `${x.type}:${x.value}`);

describe('tables', () => {
  it('a CSV header types every cell below it', () => {
    expect(t('full_name,email,iban,salary\nOdile Marchand,odile@x.fr,FR76 3000 6000 0112 3456 7890 189,52000')).toEqual([
      'PERSON:Odile Marchand',
      'EMAIL:odile@x.fr',
      'IBAN:FR76 3000 6000 0112 3456 7890 189',
    ]);
  });

  it('markdown key/value tables', () => {
    expect(t('| Name | Ryan Okafor |\n| Phone Number | 907-835-3771 |\n| Employee ID | 23-58291 |')).toEqual([
      'PERSON:Ryan Okafor',
      'PHONE:907-835-3771',
      'ID:23-58291',
    ]);
  });

  it('JSON, prose with commas, and a second header are not data', () => {
    expect(t('{\n  "Password": "x",\n  "Name": "Kyburger",\n}')).toEqual([]);
    expect(t('Name, address and phone are required.\nPlease send them, today, to us.')).toEqual([]);
    expect(t('| First Name | Email |\n|---|---|\n| Ana | ana@x.io |\n| Last Name | Phone |')).toEqual(['PERSON:Ana', 'EMAIL:ana@x.io']);
  });
});
