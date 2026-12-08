import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanCapDoc, cleanProductionNo, cleanText, likeContains, queryText } from './capLogic';

test('production no.: trimmed, any normal characters allowed, limits enforced', () => {
  assert.equal(cleanProductionNo(' 2868421 '), '2868421');
  assert.equal(cleanProductionNo(2868421), '2868421');
  assert.equal(cleanProductionNo('CAP/2026-12 #7.A'), 'CAP/2026-12 #7.A');          // "/", spaces, "." are fine because it never travels in the URL path
  assert.equal(cleanProductionNo(['123', '456']), '123');                          // repeated ?no=&no=
  assert.equal(cleanProductionNo('x'.repeat(60)).length, 60);
  assert.throws(() => cleanProductionNo('x'.repeat(61)), /at most 60/);
  for (const bad of ['', '   ', undefined, null, {}, '12\n34', '12\u0000', '\t']) assert.throws(() => cleanProductionNo(bad), /required|invalid/);
});

test('saved sheet: keeps text per cell address, manual OK/NG and the signature switch', () => {
  const d = cleanCapDoc({ values: { E6: '2.65', B12: '2868421', D5: 'No visual deviation,the same with ref. sample', E7: '' }, judge: { F6: 'NG', F7: 'OK' }, showSignatures: false });
  assert.deepEqual(d.values, { E6: '2.65', B12: '2868421', D5: 'No visual deviation,the same with ref. sample', E7: '' });
  assert.deepEqual(d.judge, { F6: 'NG', F7: 'OK' });
  assert.equal(d.showSignatures, false);
  assert.equal(cleanCapDoc({ values: {} }).showSignatures, true);                 // default: print signatures
});

test('saved sheet: junk is dropped or rejected, never stored', () => {
  const d = cleanCapDoc({ values: { E6: '1', '__proto__': 'x', 'a b': 'x', Z99999: 'x', constructor: 'x' }, judge: { F6: 'MAYBE', '__proto__': 'OK', F7: 'OK' } });
  assert.deepEqual(d.values, { E6: '1' });
  assert.deepEqual(d.judge, { F7: 'OK' });
  assert.equal(Object.getPrototypeOf(d.values), Object.prototype);
  for (const bad of [null, undefined, 'x', 5, [], {}, { values: null }, { values: [] }, { values: 'x' }]) assert.throws(() => cleanCapDoc(bad), /doc\.values/);
  assert.throws(() => cleanCapDoc({ values: { E6: 2.65 } }), /must be text/);
  assert.throws(() => cleanCapDoc({ values: { E6: 'x'.repeat(2001) } }), /too long/);
  assert.throws(() => cleanCapDoc({ values: Object.fromEntries(Array.from({ length: 301 }, (_, i) => [`A${i + 1}`, 'x'])) }), /Too many/);
});

test('optional text and search helpers', () => {
  assert.equal(cleanText('  PT Indofood  '), 'PT Indofood'); assert.equal(cleanText('   '), null); assert.equal(cleanText(undefined), null); assert.equal(cleanText(5), null);
  assert.equal(cleanText('x'.repeat(300))?.length, 255);
  assert.equal(likeContains('28%_\\'), '%28\\%\\_\\\\%');                              // wildcards in the search text are escaped
  assert.equal(queryText(' 2868 '), '2868'); assert.equal(queryText(['a', 'b']), 'a'); assert.equal(queryText(undefined), ''); assert.equal(queryText({}), '');
});
