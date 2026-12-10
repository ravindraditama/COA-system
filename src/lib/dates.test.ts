import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expiryFrom } from './dates';

test('LS Strip expiry = production date + 1 year - 1 day', () => {
  assert.equal(expiryFrom('2026-12-15', 12), '2027-12-14');     // the example of the request
  assert.equal(expiryFrom('2026-01-01', 12), '2026-12-31');
  assert.equal(expiryFrom('2026-03-31', 12), '2027-03-30');
  assert.equal(expiryFrom('2026-09-29', 12), '2027-09-28');
  assert.equal(expiryFrom('2027-01-31', 12), '2028-01-30');
  assert.equal(expiryFrom('2024-02-29', 12), '2025-02-27');     // leap day: Excel EDATE gives 28 Feb 2025, minus one day
  assert.equal(expiryFrom('2026-12-31', 12), '2027-12-30');
  assert.equal(expiryFrom('', 12), ''); assert.equal(expiryFrom('15-12-2026', 12), ''); assert.equal(expiryFrom(undefined, 12), '');
});
