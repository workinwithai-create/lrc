'use client';

import { useState } from 'react';
import type { HookCandidate } from '@/lib/song-features';
import { clipInBounds, wavClip, type Clip } from '@/lib/hook-audio';
import { clock } from './Karaoke';

type Props = {
  hooks: HookCandidate[];
  file: File | null;
  duration: number;
  preview: (range: Clip | null) => void;
  previewing: boolean;
  openVideo: (range: Clip) => void;
  active: boolean;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  download: (blob: Blob, suffix: string) => void;
};

export default function HookExtractor({hooks, file, duration, preview, previewing, openVideo, active, busy, onBusyChange, download}: Props) {
  const [custom, setCustom] = useState<{start:string; length:number}>();
  const [message, setMessage] = useState('');
  if (!active) return null;
  const suggestion = hooks[0];
  const start = custom?.start ?? String(suggestion?.start ?? 0);
  const length = custom?.length ?? (suggestion ? Math.round(suggestion.end - suggestion.start) : 15);
  const range = { start: Number(start), end: Number(start) + length };
  const valid = start !== '' && clipInBounds(range,duration);

  function adjust(start: string, length: number) {
    if (previewing) preview(null);
    setMessage('');
    setCustom({ start, length });
  }

  async function save() {
    if (!file || !valid) return;
    onBusyChange(true);
    setMessage('Preparing the clip…');
    try {
      const context = new OfflineAudioContext(2, 1, 48000);
      const audio = await context.decodeAudioData(await file.arrayBuffer());
      download(wavClip(audio, range), '-hook-' + range.start.toFixed(2) + 's.wav');
      setMessage('WAV ready. Check your downloads.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not export. Try a WAV or MP3 recording.');
    } finally { onBusyChange(false); }
  }

  return <div className="space-y-4">
    <div className="forge-panel-heading">
      <h3>Hook extractor</h3>
      <p>Ranked by chorus labels, repeated lines and lyric density. Pick a moment to hear the cut.</p>
    </div>
    {!duration && <p className="text-sm">Choose a recording to preview and export clips.</p>}
    {duration > 0 && duration < 15 ? <p className="text-sm">Use a recording at least 15 seconds long.</p> : <>
      {hooks.length > 0 && <div className="grid sm:grid-cols-2 gap-2">
        {hooks.map((h,i) => {
          const selected = start !== '' && +start === h.start && Math.abs(range.end - h.end) < .001;
          return <button key={i} type="button" disabled={busy} aria-pressed={selected}
            className={'min-w-0 p-3 border-2 text-left ' + (selected ? 'border-ink bg-gold/20' : 'border-ink/20')}
            onClick={() => {
              adjust(String(h.start), Math.round(h.end - h.start));
              if (duration) preview(h);
            }}>
            <span className="block font-bold text-xs">{i+1} · {h.label} · {clock(h.start)}–{clock(h.end)}</span>
            <span className="block font-serif text-xl italic leading-tight mt-1">{h.excerpt}</span>
          </button>;
        })}
      </div>}
      <div className="grid grid-cols-2 gap-3 text-xs font-bold">
        <label>Start (seconds)
          <input type="number" inputMode="decimal" className="w-full block mt-1 border-2 border-ink p-3 text-base"
            disabled={busy} step="any" min={0} max={duration ? duration - length : undefined}
            value={start} onChange={e => adjust(e.target.value, length)}/>
        </label>
        <label>Duration
          <select className="w-full block mt-1 border-2 border-ink p-3 text-base bg-paper" disabled={busy} value={length}
            onChange={e => adjust(start, Number(e.target.value))}>
            {[15,20,25,30].map(n => <option key={n} value={n} disabled={!!duration && n > duration}>{n} seconds</option>)}
          </select>
        </label>
      </div>
      {!!duration && !valid && <p role="alert" className="text-sm text-blood">Choose a start from 0 to {Math.floor((duration-length)*100)/100} seconds.</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="forge-action" disabled={!valid || busy} onClick={() => preview(previewing ? null : range)}>{previewing ? 'Stop preview' : 'Preview clip'}</button>
        <button type="button" className="forge-action forge-primary" disabled={!valid || busy} onClick={save}>Download WAV clip</button>
        <button type="button" className="forge-action" disabled={!valid || busy} onClick={() => openVideo(range)}>Make lyric video →</button>
      </div>
      {message && <p role="status" className="text-sm">{message}</p>}
    </>}
  </div>;
}
