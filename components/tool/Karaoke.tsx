'use client';

import { useEffect, useMemo, useRef } from 'react';
import { karaokeCues, type LrcLine } from '@/lib/lrc-timing';
import type { SongSection } from '@/lib/song-features';

export function clock(seconds: number) {
  const value = Math.floor(Math.max(0, seconds));
  return Math.floor(value / 60) + ':' + String(value % 60).padStart(2, '0');
}

type Props = {
  lines: LrcLine[];
  sections: SongSection[];
  time: number;
  duration: number;
  loop: number | null;
  onLoop: (index: number | null) => void;
  seek: (seconds: number) => void;
  download: () => void;
};

export default function Karaoke({ lines, sections, time, duration, loop, onLoop, seek, download }: Props) {
  const list = useRef<HTMLDivElement>(null);
  const index = lines.findLastIndex(l => l.seconds <= time);
  const row = lines[index];
  const next = lines[index + 1];
  const tagged = useMemo(() => lines.filter(l => l.cues?.length).length, [lines]);
  const end = next?.seconds ?? (duration || Infinity);
  const cues = useMemo(() => row ? karaokeCues(row, end) : [], [row, end]);
  const active = cues.findLastIndex(c => c.seconds <= time);
  const section = sections.find(s => time >= s.start && time < s.end);

  useEffect(() => {
    const box = list.current;
    const button = box?.children[Math.max(0, index)] as HTMLElement | undefined;
    if (box && button) box.scrollTop = button.offsetTop - (box.clientHeight - button.offsetHeight) / 2;
  }, [index]);

  return <div className="space-y-4">
    <div className="forge-karaoke-stage">
      <div className="text-xs uppercase tracking-widest text-gold">{row ? section?.label || 'Karaoke' : 'First line'}</div>
      {row ? <>
        <div className="forge-karaoke-secondary">{lines[index-1]?.text || '♪'}</div>
        <div className="forge-karaoke-current" dir="auto">
          {cues.map((cue,i) => cue.text && <span key={i} aria-current={i === active ? 'true' : undefined}
            className={i === active ? 'forge-sung-word' : i < active ? 'text-gold' : ''}>{cue.text}</span>)}
        </div>
        <div className="forge-karaoke-secondary">{next?.text || '♪'}</div>
      </> : <>
        <div className="forge-karaoke-current" dir="auto">{next?.text}</div>
        <p className="text-xs">{duration ? 'Starts in ' + Math.ceil(next.seconds - time) + 's' : 'Choose a recording to sing along'}</p>
      </>}
      <div className="text-[11px] opacity-80">{(row ?? next)?.cues ? 'Word timestamps' : 'Estimated word timing'}</div>
    </div>
    <label className="block font-mono text-xs font-bold">Loop a section
      <select className="w-full block border-2 border-ink bg-paper p-3 mt-1 text-base" disabled={!duration}
        value={loop ?? ''} onChange={e => onLoop(e.target.value === '' ? null : Number(e.target.value))}>
        <option value="">Full song</option>
        {sections.map((s,i) => <option key={i} value={i}>{s.label} · {clock(s.start)}–{clock(s.end)}</option>)}
      </select>
    </label>
    <div ref={list} className="relative max-h-48 overflow-auto divide-y divide-ink/10 border border-ink/25" aria-label="Jump to a lyric">
      {lines.map((line,i) => <button type="button" key={i} disabled={!duration || line.seconds >= duration} onClick={() => seek(line.seconds)}
        aria-current={i === index ? 'true' : undefined}
        className={'flex gap-3 items-baseline w-full p-3 text-left min-h-11 text-sm disabled:opacity-60 ' + (i === index ? 'bg-gold/25 font-bold' : '')}>
        <span className="text-xs text-mute whitespace-nowrap shrink-0">{clock(line.seconds)}</span><span dir="auto">{line.text}</span>
      </button>)}
    </div>
    {tagged > 0 && <button type="button" className="forge-action" onClick={download}>Save word-timed .lrc</button>}
    {tagged < lines.length && <p className="text-xs text-mute leading-relaxed">
      {tagged ? (lines.length - tagged) + ' lines have' : 'These lyrics have'} only line times. Highlighting follows estimated word lengths on those lines.
    </p>}
  </div>;
}
