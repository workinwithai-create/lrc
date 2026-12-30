import type { LrcLine } from './lrc-timing';

export type SongSection = { label: string; start: number; end: number; lines: LrcLine[] };
export type HookCandidate = { start: number; end: number; label: string; score: number; excerpt: string };
const SECTION_RE = /^\[((?:(?:final|last|double) +)?(?:intro|verse|pre[- ]?chorus|chorus|refrain|bridge|outro|hook|instrumental|solo|post[- ]?chorus|interlude|breakdown|break|drop|coda|build|tag)(?=\b|\d)[^\]]*)\]$/i;
const MIN_HOOK = 15;

export function lyricLines(lines: readonly LrcLine[]): LrcLine[] {
  return lines.filter(line => line.text.trim() && !/^\[[^\]]+\]$/.test(line.text.trim()));
}
const normalize = (value: string) => value.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim();

function timeline(input: readonly LrcLine[], duration?: number) {
  // A loaded recording determines the end even if its LRC runs long.
  const limit = duration && Number.isFinite(duration) && duration > 0 ? duration : Infinity;
  const rows = input.filter(l => l.seconds >= 0 && l.seconds < limit).sort((a,b) => a.seconds - b.seconds);
  const words = lyricLines(rows);
  const intervals = words.slice(1).map((w,i) => w.seconds - words[i].seconds)
    .filter(n => n >= 1 && n <= 8).sort((a,b) => a-b);
  const cadence = intervals[Math.floor(intervals.length / 2)] ?? 4;
  const end = limit === Infinity ? (rows.at(-1)?.seconds ?? 0) + cadence : limit;
  return { rows, words, end, cadence };
}

type Boundary = Pick<SongSection, 'label' | 'start'>;

// Every boundary owns the lyrics starting at that instant, including simultaneous lines.
function distribute(cuts: Boundary[], end: number, words: LrcLine[]): SongSection[] {
  let index = 0;
  return cuts.map(({label,start},i) => {
    const stop = cuts[i+1]?.start ?? end;
    const first = index;
    while (index < words.length && words[index].seconds < stop) index++;
    return {label,start,end:stop,lines:words.slice(first,index)};
  });
}

/** Mark recurring phrases, even when the verses run straight into them. */
function repeatedBlocks(words: LrcLine[]): Set<number> {
  const keys = words.map(w => normalize(w.text));
  const pairs = new Map<string,number>();
  const repeated = new Set<number>();
  // A one-line refrain needs stronger evidence than a pair of matching lines.
  const frequency = new Map<string,number>();
  for (const key of keys) frequency.set(key,(frequency.get(key) ?? 0)+1);
  keys.forEach((key,i) => {
    if (key.length >= 8 && (frequency.get(key) ?? 0) >= 3) repeated.add(i);
  });
  for (let i = 1; i < keys.length; i++) {
    if (!keys[i-1] || !keys[i] || words[i].seconds - words[i-1].seconds > 10) continue;
    const key = keys[i-1] + '\n' + keys[i];
    const first = pairs.get(key);
    if (first === undefined) pairs.set(key,i);
    else if (i - first >= 2) {
      repeated.add(first-1).add(first).add(i-1).add(i);
    }
  }
  return repeated;
}

/** Explicit section tags override the repeat and gap heuristics. */
export function detectSections(input: readonly LrcLine[], durationSeconds?: number): SongSection[] {
  const {rows, words, end, cadence} = timeline(input, durationSeconds);
  const markers = new Map<number,string>();
  for (const line of rows) {
    const tag = SECTION_RE.exec(line.text.trim());
    if (tag) markers.set(line.seconds,tag[1].trim());
  }
  if (!words.length && !markers.size) return [];

  const firstTag = markers.keys().next().value ?? Infinity;
  const firstLyric = words[0]?.seconds ?? Infinity;
  // A tag at the same instant as a lyric always wins, regardless of file order.
  if (firstTag < Infinity) {
    const cuts: Boundary[] = [];
    if (firstTag > 0) {
      if (firstLyric >= 4 || firstLyric >= firstTag) cuts.push({start:0,label:'Intro'});
      if (firstLyric < firstTag) cuts.push({start:firstLyric >= 4 ? firstLyric : 0,label:'Section 1'});
    }
    for (const [start,label] of markers) cuts.push({start,label});
    return distribute(cuts,end,words);
  }

  const cuts: Boundary[] = [];
  if (firstLyric >= 4) cuts.push({start:0,label:'Intro'});
  const repeated = repeatedBlocks(words);
  let part = 0;
  for (let i = 0; i < words.length; i++) {
    const start = words[i].seconds;
    if (i > 0 && (start === words[i-1].seconds ||
        (start - words[i-1].seconds <= 10 && repeated.has(i) === repeated.has(i-1)))) continue;
    const label = repeated.has(i) ? 'Repeated refrain' : 'Section ' + (++part);
    cuts.push({start: cuts.length ? start : 0, label});
  }
  // A long tail is a possible outro, not one indefinitely sustained lyric.
  const last = words[words.length-1].seconds + cadence;
  if (end - last >= 10) cuts.push({start:last,label:'Outro'});
  return distribute(cuts,end,words);
}

export type MapEdit =
  | {type:'split'|'move'; index:number; at:number}
  | {type:'merge'; index:number};

/** Invalid moves leave the map untouched. A split or a move never edits the source LRC. */
export function editSongMap(sections: SongSection[], lines: readonly LrcLine[], edit: MapEdit): SongSection[] {
  const {index} = edit;
  const section = sections[index];
  if (!section) return sections;
  const cuts = sections.map(({label,start}) => ({label,start}));
  if (edit.type === 'merge') {
    if (!sections[index+1]) return sections;
    cuts.splice(index+1,1);
  } else {
    const {at} = edit;
    const lower = edit.type === 'move' ? sections[index-1]?.start : section.start;
    if (!Number.isFinite(at) || lower === undefined || at <= lower || at >= section.end) return sections;
    if (edit.type === 'move') cuts[index].start = at;
    else cuts.splice(index+1,0,{label:'New section',start:at});
  }
  const end = sections[sections.length-1].end;
  return distribute(cuts,end,timeline(lines,end).words);
}

/** Rank bounded clips by section, repetition and density. A moving window handles long files. */
export function detectHooks(lines: readonly LrcLine[], durationSeconds?: number, sections?: readonly SongSection[]): HookCandidate[] {
  const {words,end} = timeline(lines,durationSeconds);
  if (!words.length || end < MIN_HOOK) return [];
  const map = sections ?? detectSections(lines,durationSeconds);
  const keys = words.map(w => normalize(w.text));
  const count = new Map<string,number>();
  for (const key of keys) if (key) count.set(key,(count.get(key) ?? 0)+1);
  const repeats = [0];
  keys.forEach((key,i) => repeats.push(repeats[i] + Number((count.get(key) ?? 0) >= 2)));

  // Use the first line of a chorus rather than padding with its instrumental lead-in.
  const candidates: HookCandidate[] = [];
  let sectionIndex = 0;
  const cursors = new Map<number,number>();
  for (let i = 0; i < words.length; i++) {
    const start = Math.min(words[i].seconds, end - MIN_HOOK);
    if (start === candidates.at(-1)?.start) continue;
    while (map[sectionIndex] && map[sectionIndex].end <= words[i].seconds) sectionIndex++;
    const section = map[sectionIndex];
    const chorus = /^(?:(?:final|last|double|repeated) +)?(?:chorus|refrain|hook)(?:\b|\d)/i.test(section?.label ?? '');
    const opening = section?.lines[0]?.seconds === words[i].seconds;
    const preferred = chorus && section ? section.end - start : 25;
    const length = [15,20,25,30].filter(n => start + n <= end)
      .sort((a,b) => Math.abs(a-preferred) - Math.abs(b-preferred))[0] ?? MIN_HOOK;
    const stop = Math.min(start + length,end);
    // Start times only advance, so each clip length has a monotonic end cursor.
    let right = Math.max(i,cursors.get(length) ?? 0);
    while (right < words.length && words[right].seconds < stop) right++;
    cursors.set(length,right);
    const repeat = repeats[right] - repeats[i];
    const score = Math.min(right-i,9) + Math.min(repeat,6)*2 + (chorus ? 15 : 0) + (opening ? 5 : 0);
    const label = chorus ? 'Chorus candidate' : repeat > 1 ? 'Repeated hook' : 'Lyric moment';
    candidates.push({start,end:stop,score,label,excerpt:words.slice(i,Math.min(right,i+2)).map(w => w.text).join(' / ')});
  }
  const best: HookCandidate[] = [];
  for (const clip of candidates.sort((a,b) => b.score-a.score || a.start-b.start)) {
    if (best.every(other => Math.abs(other.start-clip.start) >= 10)) best.push(clip);
    if (best.length === 5) break;
  }
  return best;
}

export function timedKaraokeLine(lines: readonly LrcLine[], at: number): {index: number; text: string; start: number; end: number; fraction: number} | null {
  const spoken = lyricLines(lines);
  const index = spoken.reduce((last, line, i) => line.seconds <= at ? i : last, -1);
  if(index < 0) return null;
  const start = spoken[index].seconds;
  const end = Math.max(start + .2, spoken[index + 1]?.seconds ?? start + Math.max(2, spoken[index].text.length * .07));
  return { index, text: spoken[index].text, start, end, fraction: Math.max(0,Math.min(1,(at-start)/(end-start))) };
}

export type TapResult = { expected: number; actual: number; difference: number; verdict: 'early'|'late'|'on-time' };
export function scoreTappedEntries(expected: readonly number[], actual: readonly number[]): TapResult[] {
  return actual.slice(0,expected.length).map((at,i) => {
    const difference = Math.round((at - expected[i]) * 100) / 100;
    return { expected: expected[i], actual: at, difference, verdict: difference < -.15 ? 'early' : difference > .15 ? 'late' : 'on-time' };
  });
}
