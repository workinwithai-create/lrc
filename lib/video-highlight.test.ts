import { it } from 'node:test';
import assert from 'node:assert/strict';
import { sungGlyphs, workshopLrc, karaokeCues } from './lrc-timing.ts';

it('uses the same shifted cue in karaoke and a video frame, including a clip starting mid-line', () => {
  const [line] = workshopLrc('[offset:+750]\n[00:00.25]<00:00.30>One, <00:01.20>two!<00:01.90>').lines;
  const second = karaokeCues(line, 2)[1].seconds;
  assert.equal(sungGlyphs(line, 2, second - .001, 0), 4);
  assert.equal(sungGlyphs(line, 2, .45, 0), 8);
  assert.equal(sungGlyphs(line, 2, .75, .3), 8);
  assert.equal(sungGlyphs(line, 2, .74, .3), 4);
  assert.equal(sungGlyphs(line, 2, .15, -.3), 8);
  assert.equal(sungGlyphs(line, 2, 1.16, 0), 8);
});

it('keeps estimated video boundaries on the karaoke clock across wrapped lines', () => {
  const line={text:'A   longer word',seconds:2};
  const cues = karaokeCues(line, 5);
  assert.equal(sungGlyphs(line,5,1,0),0);
  assert.equal(sungGlyphs(line,5,cues[1].seconds,0),7);
  assert.equal(sungGlyphs(line,5,cues[2].seconds,0),11);
});
