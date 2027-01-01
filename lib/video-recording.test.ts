import assert from 'node:assert/strict';
import { it } from 'node:test';
import { recordingFormats, videoRange } from './video-recording.ts';

it('prefers H.264/AAC and offers only supported recorder formats', () => {
  assert.deepEqual(recordingFormats(() => true), [
    'video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/webm;codecs=vp8,opus',
  ]);
  assert.deepEqual(recordingFormats(mime => mime === 'video/mp4'), ['video/mp4']);
  assert.deepEqual(recordingFormats(mime => mime === 'video/webm'), ['video/webm']);
  assert.deepEqual(recordingFormats(() => false), []);
});

it('requests AVC level 4.0 for full HD with a generic MP4 fallback', () => {
  assert.equal(recordingFormats(() => true, true)[0], 'video/mp4;codecs=avc1.42E028,mp4a.40.2');
  assert.deepEqual(recordingFormats(type => type === 'video/mp4', true), ['video/mp4']);
});

it('keeps hook timestamps on the original lyric clock and bounds the recording', () => {
  assert.deepEqual(videoRange(105), { start: 0, end: 105 });
  assert.deepEqual(videoRange(1000, { start: 631.25, end: 650 }), { start: 631.25, end: 650 });
  assert.deepEqual(videoRange(60, { start: 40, end: 60.01 }), { start: 40, end: 60 });
  for (const [start, end] of [[-1, 3], [0, 0], [3, 2], [2, 65], [0, NaN], [0, Infinity]]) {
    assert.throws(() => videoRange(60, { start, end }));
  }
  assert.throws(() => videoRange(NaN));
  assert.throws(() => videoRange(601));
});
