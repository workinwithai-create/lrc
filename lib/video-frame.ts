import { getWritingInterval, handwritingFraction } from './handwriting-timing';
import { sungGlyphs, type LrcLine } from './lrc-timing';

export type VideoStyle = {
  template: 'paper' | 'midnight' | 'poster';
  title: string;
  artist: string;
  lead: number;
  writing: boolean;
  karaoke?: boolean;
};

const palettes = {
  paper: { background: '#f3e7ce', ink: '#422e22', accent: '#a4371d', font: '600 SIZEpx Caveat, "Bradley Hand", cursive' },
  midnight: { background: '#111523', ink: '#fff2d7', accent: '#ffc065', font: 'italic SIZEpx "Instrument Serif", Georgia, serif' },
  poster: { background: '#f5bf32', ink: '#170f0c', accent: '#7e2115', font: 'SIZEpx Anton, Impact, sans-serif' },
};

// Wrap before revealing letters so their positions don't jump as the pen moves.
function wrap(ctx: CanvasRenderingContext2D, words: string[], maxWidth: number) {
  const rows = [''];
  for (const word of words) {
    const i = rows.length - 1;
    const next = rows[i] ? rows[i] + ' ' + word : word;
    if (rows[i] && ctx.measureText(next).width > maxWidth) rows.push(word);
    else rows[i] = next;
  }
  return rows;
}

export function paintVideoFrame(canvas: HTMLCanvasElement, lines: LrcLine[], at: number, style: VideoStyle) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Video preview is unavailable in this browser.');
  const { width: w, height: h } = canvas;
  const { title, artist, template, lead, writing } = style;
  const { background, ink, accent, font } = palettes[template];
  const wide = w > h;
  const maxWidth = w * 0.78;
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, w, h);
  if (template === 'paper') {
    ctx.fillStyle = 'rgba(65,100,153,.14)';
    for (let y = 0; y < h; y += 64) ctx.fillRect(0, y, w, 2);
    ctx.fillStyle = 'rgba(175,51,35,.34)';
    ctx.fillRect(w * .07, 0, 2, h);
  } else if (template === 'midnight') {
    const glow = ctx.createRadialGradient(w * .75, 0, 0, w * .75, 0, h * .85);
    glow.addColorStop(0, '#323755');
    glow.addColorStop(1, background);
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
  } else {
    ctx.lineWidth = 7;
    ctx.strokeStyle = ink;
    ctx.strokeRect(24, 24, w - 48, h - 48);
  }
  // The signed offset determines both cue selection and handwriting start.
  const i = lines.findLastIndex(l => l.seconds + lead <= at + 1e-9);
  const line = lines[i];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = accent;
  ctx.font = '700 26px "JetBrains Mono", monospace';
  if (line) ctx.fillText(title.toUpperCase(), w / 2, h * .125, maxWidth);
  ctx.fillRect(w / 2 - 35, h * .185, 70, 4);
  ctx.fillRect(w / 2 - 35, h * .815, 70, 4);
  if (artist) ctx.fillText(artist.toUpperCase(), w / 2, h * .875, maxWidth);

  ctx.fillStyle = ink;
  if (line && template !== 'poster') {
    ctx.globalAlpha = .47;
    ctx.font = font.replace('SIZE', '39');
    ctx.fillText(lines[i - 1]?.text ?? '', w / 2, h * .28, maxWidth);
    ctx.fillText(lines[i + 1]?.text ?? '', w / 2, h * .72, maxWidth);
    ctx.globalAlpha = 1;
  }
  const text = line?.text || title;
  const words = (template === 'poster' ? text.toUpperCase() : text).trim().split(/\s+/);
  let size = wide ? 76 : 72;
  ctx.font = font.replace('SIZE', String(size));
  let rows = wrap(ctx, words, maxWidth);
  while (rows.length * size * 1.15 > h * .34 && size > 24) {
    size -= 4;
    ctx.font = font.replace('SIZE', String(size));
    rows = wrap(ctx, words, maxWidth);
  }
  const interval = getWritingInterval(lines, i, lead, 1.1);
  const fraction = line && writing ? handwritingFraction(at, interval.start, interval.duration) : 1;
  // Use the same cue boundaries as the live stage. Count non-whitespace
  // glyphs so a line break or a timestamp inside a word never shifts the fill.
  let highlighted = style.karaoke && line
    ? sungGlyphs(line, lines[i+1]?.seconds ?? Infinity, at, lead, template === 'poster') : 0;
  const letters = rows.map(row => Array.from(row));
  let remaining = Math.ceil(fraction * letters.reduce((n, row) => n + row.length, 0));
  const spacing = Math.min(size * 1.15, h * .34 / rows.length);
  ctx.textAlign = 'left';
  for (let j = 0; j < rows.length && remaining > 0; j++) {
    const row = rows[j];
    const visible = letters[j].slice(0, remaining).join('');
    const width = ctx.measureText(row).width;
    const scale = Math.min(1, maxWidth / Math.max(1, width));
    ctx.save();
    ctx.translate((w - width * scale) / 2, h / 2 + (j - (rows.length - 1) / 2) * spacing);
    ctx.scale(scale, 1);
    ctx.fillText(visible, 0, 0);
    if (highlighted > 0) {
      let until = 0;
      while (until < letters[j].length && highlighted > 0) {
        if (letters[j][until] !== ' ') highlighted--;
        until++;
      }
      ctx.fillStyle = accent;
      ctx.fillText(letters[j].slice(0,until).join(''),0,0);
    }
    remaining -= letters[j].length;
    if (remaining <= 0 && fraction < 1) {
      ctx.fillStyle = accent;
      ctx.fillRect(ctx.measureText(visible).width + 5, -size * .32, 4, size * .64);
    }
    ctx.restore();
  }
}
