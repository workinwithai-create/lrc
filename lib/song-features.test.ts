import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { editSongMap, detectSections, detectHooks, timedKaraokeLine, scoreTappedEntries } from './song-features.ts';

const lines = [
  {seconds:0,text:'[Verse 1]'},
  {seconds:2,text:'Watching a lonely sunrise'},
  {seconds:6,text:'Nothing ever stays the same'},
  {seconds:12,text:'[Chorus]'},
  {seconds:14,text:'Come on home again'},
  {seconds:18,text:'I will always be right here'},
  {seconds:22,text:'Come on home again'},
  {seconds:26,text:'I will always be right here'},
  {seconds:31,text:'[Verse 2]'},
  {seconds:35,text:'Walking through the evening'},
  {seconds:43,text:'[Chorus]'},
  {seconds:44,text:'Come on home again'},
  {seconds:48,text:'I will always be right here'},
  {seconds:52,text:'Come on home again'},
  {seconds:56,text:'I will always be right here'},
];
describe('feature helpers',()=>{
 it('recognizes explicit sections and retains order',()=>{
   const sections=detectSections(lines,65);
   assert.deepEqual(sections.map(s=>s.label),['Verse 1','Chorus','Verse 2','Chorus']);
   assert.equal(sections[1].start,12);
 });
 it('prioritizes repeated choruses for hook clips',()=>{
   const candidates=detectHooks(lines,65);
   assert.ok(candidates.length);
   assert.match(candidates[0].label,/chorus/i);
   assert.ok(candidates[0].end-candidates[0].start >= 15);
 });
 it('provides line-level progress without claiming word-level timestamps',()=>{
   const row=timedKaraokeLine(lines,20);
   assert.equal(row?.text,'I will always be right here');
   assert.ok((row?.fraction??0)>0&&(row?.fraction??1)<1);
 });
 it('tells early from late on deliberate manual taps',()=>{
   const rows=scoreTappedEntries([5,10,15],[4.8,10.02,15.5]);
   assert.deepEqual(rows.map(r=>r.verdict),['early','on-time','late']);
 });
});
describe('arrangement map', () => {
  it('finds a recurring single-line hook without using short filler as a cue', () => {
    const rows = ['Oh', 'A repeated passage', 'Oh', 'New entry', 'A repeated passage', 'Oh', 'Last entry', 'A repeated passage']
      .map((text,i) => ({seconds:i*4,text}));
    const map = detectSections(rows,40);
    assert.deepEqual(map.filter(s => s.label === 'Repeated refrain').map(s => s.start),[4,16,28]);
  });

  it('finds untagged recurring passages, grouping punctuation and case variants', () => {
    const rows = ['Первый', 'Île!', 'près de toi', 'Deuxième', 'ÎLE', 'Près de toi.', 'Finale']
      .map((text,i) => ({seconds:6 + i * 3,text}));
    const map = detectSections(rows,45);
    assert.deepEqual(map.map(s => [s.label,s.start,s.end]),[
      ['Intro',0,6], ['Section 1',6,9], ['Repeated refrain',9,15],
      ['Section 2',15,18], ['Repeated refrain',18,24], ['Section 3',24,27], ['Outro',27,45],
    ]);
    assert.deepEqual(map.flatMap(s => s.lines),rows);
    assert.equal(detectHooks(rows,45)[0].start,9);
  });

  it('keeps markers and simultaneous lyrics together, clipping beyond the recording',() => {
    const rows = [
      {seconds:7,text:'B'}, {seconds:1,text:'A'}, {seconds:7,text:'[Hook]'},
      {seconds:7,text:'[Final Chorus]'}, {seconds:7,text:'C'},
      {seconds:10,text:'[Outro]'}, {seconds:12,text:'D'},
    ];
    const map = detectSections(rows,10);
    assert.deepEqual(map.map(s => [s.label,s.start,s.end,s.lines.map(l => l.text)]),[
      ['Section 1',0,7,['A']], ['Final Chorus',7,10,['B','C']],
    ]);
  });

  it('retains explicit instrumental sections and timed gaps before the first marker', () => {
    const map = detectSections([{seconds:8,text:'[Solo]'}, {seconds:20,text:'[Outro]'}],25);
    assert.deepEqual(map.map(s => [s.label,s.start,s.end]),[['Intro',0,8],['Solo',8,20],['Outro',20,25]]);
    assert.deepEqual(detectSections([]),[]);
    assert.deepEqual(detectSections([{seconds:10,text:'Late'}],8),[]);
  });

  it('keeps a continuous partition through splits, moves and merges', () => {
    const original = detectSections(lines,65);
    const split = editSongMap(original,lines,{type:'split',index:1,at:22});
    assert.deepEqual(split[1].lines.map(l => l.seconds),[14,18]);
    assert.deepEqual(split[2].lines.map(l => l.seconds),[22,26]);
    const moved = editSongMap(split,lines,{type:'move',index:2,at:18});
    assert.deepEqual(moved[2].lines.map(l => l.seconds),[18,22,26]);
    assert.deepEqual(moved.flatMap(s=>s.lines),original.flatMap(s=>s.lines));
    assert.deepEqual(editSongMap(moved,lines,{type:'merge',index:1}),original);
    assert.equal(original.length,4);
  });

  it('refuses zero length sections and invalid edits', () => {
    const s = detectSections(lines,65);
    assert.equal(editSongMap(s,lines,{type:'move',index:0,at:5}),s);
    assert.equal(editSongMap(s,lines,{type:'move',index:1,at:0}),s);
    assert.equal(editSongMap(s,lines,{type:'split',index:1,at:31}),s);
    assert.equal(editSongMap(s,lines,{type:'move',index:2,at:NaN}),s);
    assert.equal(editSongMap(s,lines,{type:'merge',index:3}),s);
  });
});

describe('bounded hook previews', () => {
  it('won’t suggest a clip longer than the actual track', () => {
    assert.deepEqual(detectHooks(lines,14.99),[]);
    assert.deepEqual(detectHooks(lines,15).map(x=>[x.start,x.end]),[[0,15]]);
    for (const duration of [15.01,19.75,21,30,44,45,65]) {
      const hooks = detectHooks(lines,duration);
      assert.ok(hooks.length > 0 && hooks.length <= 5);
      for (const h of hooks) {
        assert.ok(h.start >= 0 && h.end <= duration);
        assert.ok([15,20,25,30].includes(Math.round(h.end-h.start)));
        assert.ok(hooks.every(other => other === h || Math.abs(other.start - h.start) >= 10));
      }
    }
  });

  it('uses the edited arrangement and distinguishes a pre-chorus from a chorus', () => {
    const rows = [
      {seconds:0,text:'[Pre-Chorus]'}, {seconds:1,text:'A'},
      {seconds:8,text:'B'}, {seconds:20,text:'[Verse 1]'}, {seconds:21,text:'C'},
    ];
    const map = detectSections(rows,40);
    assert.equal(detectHooks(rows,40)[0].label,'Lyric moment');
    map[1].label = 'Chorus';
    const best = detectHooks(rows,40,map)[0];
    assert.equal(best.label,'Chorus candidate');
    assert.equal(best.start,21);
  });
});
