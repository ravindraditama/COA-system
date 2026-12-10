import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judge } from './judge';

test('numeric specifications from the Data sheet', () => {
  assert.equal(judge('162±0.5', '162'), 'OK');
  assert.equal(judge('162±0.5', '162.6'), 'NG');
  assert.equal(judge('130±0.3', '129.9'), 'OK');
  assert.equal(judge('200±4%', '208'), 'OK');
  assert.equal(judge('200±4%', '209'), 'NG');
  assert.equal(judge('100-160', '124'), 'OK');
  assert.equal(judge('100-160', '99'), 'NG');
  assert.equal(judge('≥120', '288'), 'OK');
  assert.equal(judge('≥120', '119'), 'NG');
  assert.equal(judge('≤5', '<1'), 'OK');
  assert.equal(judge('≤0.8', '0.9'), 'NG');
  assert.equal(judge('±0.8', '0.1'), 'OK');
  assert.equal(judge('35+0/-0.5', '35'), 'OK');
  assert.equal(judge('35+0/-0.5', '35.2'), 'NG');
  assert.equal(judge('5-8', '6'), 'OK');
});
test('grades, text specs and empty values', () => {
  assert.equal(judge('Min. 60N/m or Grade 2，Max. Grade 1', 'Grade 1'), 'OK');
  assert.equal(judge('Min. 60N/m or Grade 2，Max. Grade 1', 'Grade 3'), 'NG');
  assert.equal(judge('Min. 60N/m or Grade 2，Max. Grade 1', '75'), 'OK');
  assert.equal(judge('No contamination and dirt', 'OK'), 'OK');
  assert.equal(judge('No contamination and dirt', 'NG'), 'NG');
  assert.equal(judge('≥230', 'Inseparable'), 'OK');
  assert.equal(judge('162±0.5', ''), null);
  assert.equal(judge('N/A', '12'), 'OK');
});

test('a text result that repeats the specification is OK (CAP appearance row); anything else stays undecided', () => {
  const spec = 'No visual deviation,the same with ref. sample';
  assert.equal(judge(spec, 'No visual deviation,the same with ref. sample'), 'OK');
  assert.equal(judge(spec, '  no visual deviation,the same   with ref. sample '), 'OK');   // case / spacing do not matter
  assert.equal(judge(spec, 'Scratched'), null);                                           // different text: the user decides with the OK / NG drop-down
  assert.equal(judge(spec, ''), null);
  assert.equal(judge(spec, 'NG'), 'NG');
  assert.equal(judge('', 'anything'), 'OK');                                              // unchanged: no specification
});

test('CAP physical rows: spec like 2.60±0.30 against the typed test result', () => {
  assert.equal(judge('2.60±0.30', '2.65'), 'OK');
  assert.equal(judge('2.60±0.30', '2,85'), 'OK');          // decimal comma, upper limit
  assert.equal(judge('2.60±0.30', '2.2'), 'NG');
  assert.equal(judge('0.91±0.05', '0.97'), 'NG');
  assert.equal(judge('34.40±0.30', '34.7'), 'OK');
  assert.equal(judge('25.80±0.30', ''), null);              // nothing typed yet
});

test('equal-text rule does not change existing numeric / grade outcomes', () => {
  assert.equal(judge('≥120', '≥120'), 'OK');
  assert.equal(judge('Min. 60N/m or Grade 2，Max. Grade 1', 'Grade 1'), 'OK');
  assert.equal(judge('Min. 60N/m or Grade 2，Max. Grade 1', 'Grade 3'), 'NG');
  assert.equal(judge('Inseparable', 'Inseparable'), 'OK');
  assert.equal(judge('≤5', '<1'), 'OK');
});
