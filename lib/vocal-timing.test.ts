import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cueTarget, matchEntries, measureEntry, vocalOnsets } from './vocal-timing.ts';

const rate = 8000;
const track = () => new Float32Array(4 * rate);
describe('vocal timing', () => {
  it('detects entries on either channel and measures signed delay after correction', () => {
    const left = track(), right = track();
    left.fill(.25, .88 * rate, 1.2 * rate);
    right.fill(.05, 2.18 * rate, 2.6 * rate);
    const attacks = vocalOnsets([left, right], rate);
    assert.deepEqual(attacks, [.88, 2.18]);
    const rows = matchEntries([1, 2, 3], attacks, 40);
    assert.deepEqual(rows.map(r => r.deltaMs), [-160, 140, null]);
    assert.equal(rows[2].actual, null);
  });
  it('rejects silence, a click, and a continuous noise floor', () => {
    const samples = track();
    assert.deepEqual(vocalOnsets([samples], rate), []);
    samples.fill(.004);
    samples.fill(.7, rate, rate + 50);
    assert.deepEqual(vocalOnsets([samples], rate), []);
    samples.fill(.15, 2 * rate, 2.4 * rate);
    assert.deepEqual(vocalOnsets([samples], rate), [2]);
  });
  it('matches once, marks ambiguity, and declines distant attacks', () => {
    const entries = matchEntries([1, 1.4, 3, 5, 7], [1.35, 2.88, 3.08, 5.45, 8], 0);
    assert.deepEqual(entries.map(r => r.actual), [null, 1.35, 3.08, 5.45, null]);
    assert.deepEqual(entries.map(r => r.review), [false, false, true, true, false]);
    assert.equal(matchEntries([1], [2.1], 1100)[0].deltaMs, 0);
    const snapped = matchEntries([1, 1], [1.04], 0);
    assert.equal(snapped.filter(r => r.actual !== null).length, 1);
    assert.equal(snapped[1].review, true);
  });
  it('uses the intended beat, even if a late take lands nearer a different one', () => {
    const grid = { bpm: 120, firstBeat: .1, divisions: 2 } as const;
    const cue = cueTarget(1.34, grid);
    assert.equal(cue, 1.35);
    assert.equal(measureEntry(cue, 1.6, 0).deltaMs, 250);
    assert.equal(cueTarget(1.34), 1.34);
    assert.equal(cueTarget(0, grid), .1);
    assert.equal(measureEntry(1, .97, 20).deltaMs, -50);
  });
});
