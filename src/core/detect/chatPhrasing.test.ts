// Secrets and dates the way people type them in chat: no "password:" label, no full date.
import { describe, expect, it } from 'vitest';
import { detectSync } from './index';
import { shiftDate } from '../vault';

const found = (t: string) => detectSync(t, { policy: null }).map((s) => `${s.type}:${s.value}`);

describe('quoted secrets after a secret word', () => {
  it.each([
    ['re-wite my key "@21-21--21-@21-21--21-21$--21-21-2-$9-9*-1.1.1.-1-1-1"', '@21-21--21-@21-21--21-21$--21-21-2-$9-9*-1.1.1.-1-1-1'],
    ['this is a password "99999"', '99999'],
    ["the wifi password for the office 'Xk!9mPq2'", 'Xk!9mPq2'],
    ['my pin “4821”', '4821'],
    ['use the api key `ab12cd34ef`', 'ab12cd34ef'],
    ['mot de passe "soleil2024"', 'soleil2024'],
  ])('%s', (text, secret) => expect(found(text)).toContain(`SECRET:${secret}`));

  it.each([
    'the key "name" holds the user name',
    'the token "user_id" in the payload',
    'open the key file "config.json" first',
    'password field "Email" on the form',
    'password "required"',
    'the key "v1" was renamed',
  ])('leaves %s alone', (text) => expect(found(text).filter((s) => s.startsWith('SECRET:'))).toEqual([]));
});

describe('partial dates', () => {
  it.each([
    ['1st July', '1st July'],
    ['July 2020', 'July 2020'],
    ['born on July 4th in Rabat', 'July 4th'],
    ['née le 15 mars', '15 mars'],
    ['meeting on 3 Jan', '3 Jan'],
    ['started in September, 2019', 'September, 2019'],
    ['the 5th of May', '5th of May'],
    ['due 1st may', '1st may'],
  ])('%s', (text, date) => expect(found(text)).toContain(`DATE:${date}`));

  it('a full date stays one span', () => expect(found('1st July 2020')).toEqual(['DATE:1st July 2020']));

  it.each(['you may 5 times', 'we march 3 miles', 'July 45', 'May I ask', 'version 2 of March plans'])('leaves %s alone', (text) =>
    expect(found(text).filter((s) => s.startsWith('DATE:'))).toEqual([]),
  );

  it.each([
    ['1st July', 10, '11th July'],
    ['July 4th', 30, 'August 3rd'],
    ['15 mars', -20, '24 février'],
    ['July 2020', 40, 'August 2020'],
    ['September, 2019', 30, 'October, 2019'],
    ['29 February', 1, '1 March'],
    ['5th of May', 1, '6th of May'],
  ])('shifts %s by %d days -> %s', (real, days, want) => expect(shiftDate(real, days)).toBe(want));
});
