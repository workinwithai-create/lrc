/** LRC parsing and correction tools. Shared between the timing editor and save API. */
export type WordCue = { seconds: number; text: string };
export type LrcLine = { seconds: number; text: string; cues?: WordCue[] };
export type LrcDocument = { metadata: string[]; lines: LrcLine[] };

const STAMP = /^\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\](.*)$/;
const TAG = /^\[[a-z][a-z0-9_-]*:[^\]\r\n]*\]$/i;

// Enhanced LRC places an absolute <mm:ss.cc> before each word or syllable.
// Preserve whitespace, including a final empty cue marking the end of a phrase.
const WORD_STAMP = /<(\d{1,3}):([0-5]\d)(?:[.:](\d{1,3}))?>/g;

export function simpleLrc(raw: string) {
  return raw.split('\n').map(row => STAMP.test(row) ? row.replace(WORD_STAMP, '') : row).join('\n');
}

function parseLine(seconds: number, raw: string): LrcLine {
  const marks = Array.from(raw.matchAll(WORD_STAMP));
  if (!marks.length) return { seconds, text: raw };
  const cues: WordCue[] = [];
  if (marks[0].index) cues.push({ seconds, text: raw.slice(0, marks[0].index) });
  marks.forEach((m, i) => {
    const at = Number(m[1]) * 60 + Number(m[2]) + Number((m[3] ?? '').padEnd(3, '0')) / 1000;
    const part = raw.slice(m.index! + m[0].length, marks[i + 1]?.index);
    const last = cues.at(-1);
    if (last && !last.text.trim()) {
      last.text += part;
      last.seconds = at;
    } else cues.push({ seconds: at, text: part });
  });
  const text = cues.map(c => c.text).join('');
  if (cues.some((c, i) => i > 0 && c.seconds < cues[i-1].seconds)) return { seconds, text };
  return { seconds, text, cues };
}

function shiftLine(line: LrcLine, targetSeconds: number): LrcLine {
  // Absolute word cues need the full shift even when the line moves before zero.
  const delta = targetSeconds - line.seconds;
  const seconds = Math.max(0, targetSeconds);
  return line.cues ? { ...line, seconds, cues: line.cues.map(c => ({
    ...c, seconds: Math.max(0, Math.round((c.seconds + delta) * 1000) / 1000),
  })) } : { ...line, seconds };
}

export function parseLrc(input: string): LrcDocument {
  const metadata: string[] = [];
  const lines: LrcLine[] = [];
  for (const raw of input.replace(/\r\n?/g, '\n').split('\n')) {
    const value = raw.trim();
    if (!value) continue;
    const match = STAMP.exec(value);
    if (match) {
      const minutes = Number(match[1]);
      const seconds = Number(match[2]);
      const fraction = Number((match[3] ?? '').padEnd(3, '0')) / 1000;
      if (seconds < 60) lines.push(parseLine(minutes * 60 + seconds + fraction, match[4]));
    } else if (TAG.test(value)) {
      metadata.push(value);
    }
  }
  return { metadata, lines };
}

/** Expand repeated timestamps and untimed headings only during workshop import.
 * Editor/API parsing intentionally retains the original order for validation. */
export function workshopLrc(input: string): LrcDocument {
  const rows: string[] = [];
  let heading = '';
  let size = 0;
  for (const raw of input.split(/\r?\n/)) {
    const row = raw.trim();
    if (/^\[[^:\]]+\]$/.test(row)) { heading = row; continue; }
    const prefix = /^(?:\[\d{1,3}:[0-5]\d(?:[.:]\d{1,3})?\])+/.exec(row)?.[0];
    if (!prefix) { if (TAG.test(row)) rows.push(row); continue; }
    const text = row.slice(prefix.length);
    for (const stamp of prefix.match(/\[[^\]]+\]/g) ?? []) {
      size += stamp.length + text.length;
      if (size > 1_000_000 || rows.length > 5000) throw new Error('Choose a shorter LRC with fewer repeated lines.');
      if (heading) { rows.push(stamp + heading); heading = ''; }
      rows.push(stamp + text);
    }
  }
  const doc = parseLrc(rows.join('\n'));
  const offset = doc.metadata.find(x => /^\[offset:[+-]?\d+\]$/i.test(x));
  const shift = offset ? Number(offset.slice(8, -1)) / 1000 : 0;
  if (Number.isFinite(shift) && shift) {
    doc.metadata = doc.metadata.filter(x => !/^\[offset:/i.test(x));
    doc.lines = doc.lines.map(line => shiftLine(line, line.seconds - shift));
  }
  doc.lines.sort((a, b) => a.seconds - b.seconds);
  return doc;
}

export function formatLrcTimestamp(rawSeconds: number): string {
  const hundredths = Math.round(Math.max(0, Number.isFinite(rawSeconds) ? rawSeconds : 0) * 100);
  const mm = Math.floor(hundredths / 6000);
  const ss = Math.floor((hundredths % 6000) / 100);
  const cc = hundredths % 100;
  return `[${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}.${String(cc).padStart(2, '0')}]`;
}

export function serializeLrc(doc: LrcDocument): string {
  const header = doc.metadata.filter(x => TAG.test(x));
  const timed = doc.lines.map(({ seconds, text, cues }) => {
    const body = cues?.length && cues.map(c => c.text).join('') === text
      ? cues.map(c => '<' + formatLrcTimestamp(c.seconds).slice(1,-1) + '>' + c.text).join('')
      : text;
    return formatLrcTimestamp(seconds) + body.replace(/[\r\n]/g, ' ');
  });
  return [...header, '', ...timed, ''].join('\n');
}

/** Keep the writer's original line order, even with repeated choruses and section markers. */
export function retimeLine(lines: LrcLine[], index: number, atSeconds: number): LrcLine[] {
  if (index < 0 || index >= lines.length || !Number.isFinite(atSeconds)) return lines;
  const prev = index > 0 ? lines[index - 1].seconds : 0;
  const next = index < lines.length - 1 ? lines[index + 1].seconds : Infinity;
  const lo = Math.max(0, prev + (index > 0 ? 0.01 : 0));
  const hi = Number.isFinite(next) ? Math.max(lo, next - 0.01) : Infinity;
  const changed = [...lines];
  changed[index] = shiftLine(changed[index], Math.round(Math.min(hi, Math.max(lo, atSeconds)) * 100) / 100);
  return changed;
}

/** Keep source spelling and punctuation. Never attach unmatched timestamps to a word. */
export function withWordTimes(text: string, seconds: number, words: {start:number; end:number}[] | undefined, offset: number): LrcLine {
  const result = { seconds, text };
  if (!words?.length) return result;
  const tokens = text.match(/\s*\S+\s*/gu) ?? [];
  if (tokens.length !== words.length) return result;
  const cues = words.map((w, i) => ({ text: tokens[i], seconds: Math.max(0, w.start - offset) }));
  if (cues.some((c, i) => !Number.isFinite(c.seconds) || c.seconds < (i ? cues[i-1].seconds : seconds) - .01)) return result;
  const end = words[words.length-1].end - offset;
  if (Number.isFinite(end) && end > cues[cues.length-1].seconds) cues.push({ seconds: end, text: '' });
  return { ...result, cues };
}

/** Use real inline cues when present. Ordinary LRC has only a line start, so
 * weight word lengths gently and leave instrumental gaps free of highlights. */
export function karaokeCues(line: LrcLine, next: number): WordCue[] {
  if (line.cues?.some(c => c.text.trim())) return line.cues;
  const tokens = line.text.match(/\S+\s*/gu) ?? [];
  const weights = tokens.map(word => Math.sqrt(Math.min(12, word.trim().length)));
  const total = weights.reduce((a,b) => a+b, 0);
  const window = Math.max(0, Math.min(next - line.seconds, Math.max(1.6, tokens.length * .65)));
  let position = 0;
  const timed = tokens.map((text, i) => {
    const seconds = line.seconds + window * position / total;
    position += weights[i];
    return { text, seconds };
  });
  return [...timed, { seconds: line.seconds + window, text: '' }];
}

/** Count printable cue positions independently of canvas wrapping. */
export function sungGlyphs(line: LrcLine, next: number, at: number, lead: number, uppercase = false) {
  let count = 0;
  for (const cue of karaokeCues(line, next)) {
    if (cue.seconds + lead > at + 1e-9) break;
    const part = uppercase ? cue.text.toUpperCase() : cue.text;
    count += Array.from(part.replace(/\s/g,'')).length;
  }
  return count;
}
