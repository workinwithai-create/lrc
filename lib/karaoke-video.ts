import type { LrcLine, WordCue } from './lrc-timing';

export type SingingLine = LrcLine & { cues: WordCue[] };

/** A line can appear before its first word. Only advance the highlight on a cue. */
export function singingFrame(lines: SingingLine[], time: number) {
  let index = lines.findLastIndex(line => line.seconds <= time);
  const next = lines[index + 1];
  const current = lines[index];
  const last = current?.cues.at(-1);
  const end = !current ? -Infinity : last && !last.text.trim()
    ? last.seconds : Math.max(current.seconds + 2, (last?.seconds ?? current.seconds) + 1);
  if (next && time >= end && next.seconds - time <= 3 && (!current || next.seconds - end > 5)) {
    return { index: index + 1, countdown: Math.ceil(next.seconds - time) };
  }
  if (!current || (time > end + 1 && (!next || next.seconds - end > 5))) {
    return { index: -1, countdown: 0 };
  }
  if (next && time >= Math.max(end, next.seconds - .75)) index++;
  return { index, countdown: 0 };
}

export function sungFraction(cues: WordCue[], at: number, limit: number) {
  let count = 0;
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    if (cue.seconds > at) break;
    const end = Math.min(cues[i + 1]?.seconds ?? cue.seconds + .55, limit);
    const progress = end > cue.seconds ? Math.min(1, (at - cue.seconds) / (end - cue.seconds)) : 1;
    count += cue.text.length * progress;
  }
  return count;
}

type Frame = {
  lines: SingingLine[];
  title: string;
  artist: string;
  lead: number;
  backdrop: HTMLImageElement | null;
  duration: number;
};

const cream = '#fff9e9', gold = '#ffbe57';

function lyric(ctx: CanvasRenderingContext2D, text: string, y: number, sung?: number) {
  const main = sung !== undefined;
  const { width, height } = ctx.canvas;
  const wide = width > height;
  const max = width * (wide ? .69 : .90);
  let size = Math.round(Math.min(width, height) * (main ? .095 : .058));
  const words = Array.from(text.matchAll(/\S+/gu));
  let rows: { text: string; offset: number }[];
  do {
    ctx.font = 'bold ' + size + 'px Arial, sans-serif';
    rows = [];
    for (const word of words) {
      const row = rows.at(-1);
      const candidate = row && text.slice(row.offset, word.index! + word[0].length);
      if (row && candidate && ctx.measureText(candidate).width <= max) row.text = candidate;
      else rows.push({ text: word[0], offset: word.index! });
    }
    if (rows.length * size * 1.14 <= height * (main ? .31 : .20) || size <= 18) break;
    size -= 3;
  } while (true);
  const spacing = Math.min(size * 1.14, height * (main ? .31 : .20) / rows.length);
  rows.forEach((row, i) => {
    const baseline = y + (i - (rows.length - 1) / 2) * spacing;
    const measure = ctx.measureText(row.text).width;
    ctx.fillStyle = main ? cream : '#b7c1d1';
    ctx.fillText(row.text, width / 2, baseline, max);
    if (sung === undefined || sung <= row.offset) return;
    const pos = Math.min(row.text.length, sung - row.offset);
    const a = ctx.measureText(row.text.slice(0, Math.floor(pos))).width;
    const b = ctx.measureText(row.text.slice(0, Math.ceil(pos))).width;
    const scale = Math.min(1, max / Math.max(1, measure));
    const edge = width / 2 + (a + (pos % 1) * (b - a) - measure / 2) * scale;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, edge, height);
    ctx.clip();
    ctx.fillStyle = gold;
    ctx.fillText(row.text, width / 2, baseline, max);
    ctx.restore();
  });
}

export function paintKaraoke(ctx: CanvasRenderingContext2D, at: number, frame: Frame) {
  const { lines, title, artist, lead, backdrop, duration } = frame;
  const { width: w, height: h } = ctx.canvas;
  const size = Math.min(w, h);
  const time = at - lead;
  const { index, countdown } = singingFrame(lines, time);
  const line = lines[index];
  ctx.save();
  ctx.fillStyle = '#040b18';
  ctx.fillRect(0, 0, w, h);
  if (backdrop) {
    const scale = Math.max(w / backdrop.width, h / backdrop.height);
    const sw = backdrop.width * scale, sh = backdrop.height * scale;
    ctx.drawImage(backdrop, (w - sw) / 2, (h - sh) / 2, sw, sh);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = gold;
  ctx.font = 'bold ' + size * .036 + 'px "JetBrains Mono", monospace';
  const label = line ? title.toUpperCase() : 'KARAOKE NIGHT';
  const labelY = h * (line ? .14 : .30);
  ctx.fillText(label, w / 2, labelY, w * .56);
  const gap = Math.min(ctx.measureText(label).width / 2, w * .28) + size * .034;
  for (const side of [-1, 1]) ctx.fillRect(w / 2 + gap * side, labelY, side * size * .074, 2);
  if (!line) {
    ctx.fillStyle = cream;
    ctx.font = 'bold ' + size * .13 + 'px Anton, Impact, sans-serif';
    ctx.fillText(title.toUpperCase(), w / 2, h * .47, w * .7);
    ctx.font = 'italic ' + size * .054 + 'px Georgia, serif';
    ctx.fillText(artist, w / 2, h * .63, w * .72);
  } else {
    if (countdown) {
      ctx.font = 'bold ' + size * .06 + 'px Arial, sans-serif';
      ctx.fillText(String(countdown), w / 2, h * .243);
    }
    const next = lines[index + 1];
    lyric(ctx, line.text, h * .45, sungFraction(line.cues, time, next?.seconds ?? duration));
    if (next && next.seconds < duration) lyric(ctx, next.text, h * .70);
  }
  if (duration > 0) {
    ctx.fillStyle = '#465063';
    ctx.fillRect(w * .19, h * .875, w * .62, 3);
    ctx.fillStyle = gold;
    ctx.fillRect(w * .19, h * .875, w * .62 * Math.min(1, at / duration), 3);
  }
  ctx.restore();
}
