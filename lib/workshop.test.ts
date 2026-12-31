import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { karaokeCues, parseLrc, retimeLine, serializeLrc, simpleLrc, withWordTimes, workshopLrc } from './lrc-timing.ts';
import { clipInBounds, wavClip } from './hook-audio.ts';
import { getWritingInterval } from './handwriting-timing.ts';

describe('Workshop lyrics', () => {
  it('keeps word times, punctuation and a phrase end across save and retime', () => {
    const doc = parseLrc('[ti:Take 1]\n[00:03.00]<00:03.00>One, <00:03.87>two!<00:04.00>');
    assert.equal(doc.lines[0].text, 'One, two!');
    assert.deepEqual(parseLrc(serializeLrc(doc)), doc);
    const retimed = retimeLine(doc.lines, 0, 4.25);
    assert.deepEqual(retimed[0].cues?.map(x => x.seconds), [4.25, 5.12, 5.25]);
    const changed = serializeLrc({ metadata: [], lines: [{...retimed[0],text:'Edited text'}] });
    assert.doesNotMatch(changed, /</);
    assert.match(changed, /Edited text/);
  });
  it('uses transcription times with the same offset as the line and preserves plain exports', () => {
    const words = [{start:1,end:1.2},{start:1.7,end:1.9}];
    const line = withWordTimes('One, two!', .75, words, .25);
    const lrc = serializeLrc({metadata:[], lines:[line]});
    assert.equal(lrc.trim(), '[00:00.75]<00:00.75>One, <00:01.45>two!<00:01.65>');
    assert.equal(simpleLrc(lrc).trim(),'[00:00.75]One, two!');
    assert.equal(withWordTimes('One two three', .75, words, .25).cues,undefined);
  });
  it('reads repeated time tags, bare sections and positive millisecond offsets in order', () => {
    const doc = workshopLrc('[offset:+200]\n[Chorus]\n[00:02][00:12]Count two\n[00:06]Count three');
    assert.deepEqual(doc.lines.map(l => [l.seconds,l.text]), [[1.8,'[Chorus]'],[1.8,'Count two'],[5.8,'Count three'],[11.8,'Count two']]);
    assert.throws(() => workshopLrc('[00:02]'.repeat(5010)+'Test'));
  });
  it('applies the full offset to each word and phrase end when the line crosses zero', () => {
    const doc = workshopLrc('[ti:Test]\n[offset:+750]\n[00:00.25]<00:00.30>One, <00:01.20>two!<00:01.90>\n[00:02.75]Next');
    const [first, next] = doc.lines;
    assert.deepEqual(doc.metadata, ['[ti:Test]']);
    assert.equal(first.seconds, 0);
    assert.deepEqual(karaokeCues(first, next.seconds), [
      { seconds: 0, text: 'One, ' },
      { seconds: 0.45, text: 'two!' },
      { seconds: 1.15, text: '' },
    ]);
    assert.equal(getWritingInterval(doc.lines, 0, -0.3).start, 0);
    assert.equal(getWritingInterval(doc.lines, 1, -0.3).start, 1.7);
    assert.deepEqual(workshopLrc(serializeLrc(doc)), doc);
  });
  it('shifts delayed first words even if the line already starts at zero', () => {
    const [line] = workshopLrc('[offset:375]\n[00:00]<00:00.501>Wait<00:00.999>').lines;
    assert.equal(line.seconds, 0);
    assert.deepEqual(line.cues?.map(c => c.seconds), [0.126, 0.624]);
  });
  it('delays both the line and its absolute cues for a negative offset', () => {
    const [line] = workshopLrc('[offset:-250]\n[00:00.50]<00:00.60>Go<00:01.10>').lines;
    assert.equal(line.seconds, 0.75);
    assert.deepEqual(line.cues?.map(c => c.seconds), [0.85, 1.35]);
  });
  it('estimates missing cues inside the line and clears the last word before long gaps', () => {
    const cues = karaokeCues({seconds:5,text:'One two three'}, 30);
    assert.equal(cues[0].seconds,5);
    assert.equal(cues.at(-1)?.text, '');
    assert.ok(cues.every((c,i) => c.seconds < 12 && (!i || c.seconds > cues[i-1].seconds)));
    assert.equal(karaokeCues({seconds:5,text:'One two three'},6).at(-1)?.seconds,6);
  });
});

describe('Hook export', () => {
  it('exports exactly the selected PCM frames with the chosen start and both channels', async () => {
    const tracks = [new Float32Array(320),new Float32Array(320)];
    tracks[0][25] = -1; tracks[1][25] = 1;
    const source = { length:320, sampleRate:10, numberOfChannels:2, getChannelData:(i:number) => tracks[i] };
    const blob = wavClip(source,{start:2.5,end:17.5});
    const bytes = new DataView(await blob.arrayBuffer());
    assert.equal(bytes.byteLength,44 + 150 * 4);
    assert.equal(bytes.getUint16(22,true),2);
    assert.equal(bytes.getInt16(44,true),-32768);
    assert.equal(bytes.getInt16(46,true),32767);
    assert.throws(() => wavClip(source,{start:3,end:33}));
    assert.equal(clipInBounds({start:0,end:14},32),false);
    assert.equal(clipInBounds({start:2,end:32},32),true);
  });
});
