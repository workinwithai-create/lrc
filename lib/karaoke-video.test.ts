import { it } from 'node:test';
import assert from 'node:assert/strict';
import { singingFrame, sungFraction } from './karaoke-video.ts';

const line = (seconds: number) => ({
  seconds, text: 'One two', cues: [
    { text: 'One ', seconds }, { text: 'two', seconds: seconds + 1 }, { text: '', seconds: seconds + 2 },
  ],
});

it('shows the first lyric three seconds before the song and counts back in after a break', () => {
  const lines = [line(5), line(8), line(18)];
  assert.equal(singingFrame(lines, 1).index, -1);
  assert.deepEqual(singingFrame(lines, 2.3), {index: 0, countdown: 3});
  assert.equal(singingFrame(lines, 7.5).index, 1);
  assert.equal(singingFrame(lines, 13).index, -1);
  assert.deepEqual(singingFrame(lines, 16.9), {index: 2, countdown: 2});
  assert.equal(singingFrame(lines, 19.5).index, 2);
  assert.equal(singingFrame(lines, 22).index, -1);
  assert.equal(singingFrame([], 0).index, -1);
});

it('seeks, rewinds and sweeps words using absolute song times', () => {
  const { cues } = line(32);
  assert.equal(sungFraction(cues, 33.5, 35), 5.5);
  assert.equal(sungFraction(cues, 31.99, 35), 0);
  assert.equal(sungFraction(cues, 33, 35), 4);
  assert.equal(sungFraction(cues, 34, 35), 7);
});
