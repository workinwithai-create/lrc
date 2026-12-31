'use client';

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { LrcLine } from '@/lib/lrc-timing';
import { cueTarget, matchEntries, measureEntry, vocalOnsets, type BeatGrid } from '@/lib/vocal-timing';

type Props = {
  lines: LrcLine[];
  audioFile: File | null;
  player: RefObject<HTMLAudioElement | null>;
  time: number;
  seek: (seconds: number) => void;
  active?: boolean;
};

const control = 'block w-full min-w-0 border border-ink bg-paper p-2 mt-1 text-base';
const button = 'border border-ink px-3 py-3 text-xs font-bold disabled:opacity-40';
const signed = (ms: number) => (ms > 0 ? '+' : '') + ms + ' ms';
const clock = (sec: number) => {
  const ticks = Math.round(sec * 100);
  return Math.floor(ticks / 6000) + ':' + (ticks % 6000 / 100).toFixed(2).padStart(5, '0');
};

export default function TimingCoach({ lines, audioFile, player, time, seek, active = true }: Props) {
  const [tapping, setTapping] = useState(false);
  const [taps, setTaps] = useState<(number | null)[]>([]);
  const [take, setTake] = useState<{ file: File; onsets: number[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [bpm, setBpm] = useState('');
  const [firstBeat, setFirstBeat] = useState('');
  const [divisions, setDivisions] = useState<BeatGrid['divisions']>(2);
  const [delay, setDelay] = useState('');
  const request = useRef(0);
  const preview = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    setTake(null);
    setTaps([]);
    setBusy(false);
    setError('');
    return () => { request.current++; };
  }, [audioFile, lines]);

  useEffect(() => {
    if (!take || tapping || !active || !preview.current) return;
    const audio = preview.current, track = player.current;
    const url = URL.createObjectURL(take.file);
    const stop = () => audio.pause();
    audio.src = url;
    track?.addEventListener('play', stop);
    return () => {
      stop();
      track?.removeEventListener('play', stop);
      audio.removeAttribute('src');
      URL.revokeObjectURL(url);
    };
  }, [take, tapping, active, player]);

  const valid = (!bpm || (+bpm >= 20 && +bpm <= 400 && +firstBeat >= 0 && +firstBeat <= 3600))
    && Math.abs(+delay) <= 5000;
  const targets = useMemo(() => {
    const grid = valid && bpm ? { bpm: +bpm, firstBeat: +firstBeat, divisions } : undefined;
    return lines.map(line => cueTarget(line.seconds, grid));
  }, [lines, valid, bpm, firstBeat, divisions]);
  const rows = useMemo(() => {
    if (!valid) return [];
    if (tapping) return taps.map((at, i) => measureEntry(targets[i], at, +delay));
    return take ? matchEntries(targets, take.onsets, +delay) : [];
  }, [take, targets, delay, taps, tapping, valid]);

  async function analyse(file: File) {
    const id = ++request.current;
    setBusy(true);
    setTake(null);
    setError('');
    try {
      // Downsample during decoding to limit memory use on phones.
      const context = new OfflineAudioContext(1, 1, 16000);
      const audio = await context.decodeAudioData(await file.arrayBuffer());
      if (id !== request.current) return;
      const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
      setTake({ file, onsets: vocalOnsets(channels, audio.sampleRate) });
    } catch {
      if (id === request.current) setError('Could not decode this take. Try an isolated WAV or MP3.');
    } finally {
      if (id === request.current) setBusy(false);
    }
  }

  function tap() {
    const audio = player.current;
    if (!audio || audio.paused || audio.seeking) {
      setError('Start playback before tapping an entry.');
      return;
    }
    setError('');
    setTaps([...taps, audio.currentTime]);
  }

  function listen(i: number) {
    const entry = rows[i];
    if (tapping) return seek(Math.max(0, entry.target - 1));
    const audio = preview.current;
    if (!audio) return;
    audio.currentTime = Math.max(0, (entry.actual ?? entry.target + +delay / 1000) - 1);
    void audio.play().catch(() => setError('Could not play this take. Try a WAV or MP3.'));
  }

  if (!active) return null;
  const scored = rows.flatMap(row => row.deltaMs === null || row.review ? [] : [row.deltaMs]);
  const offset = Math.round(scored.reduce((sum, ms) => sum + ms, 0) / (scored.length || 1));
  const spread = Math.round(scored.reduce((sum, ms) => sum + Math.abs(ms), 0) / (scored.length || 1));
  const next = lines[taps.length];

  return <div className="space-y-4">
    <div className="forge-panel-heading">
      <h3>Vocal timing coach</h3>
      <p>Compare each entrance with your timed lyrics, or set a tempo to measure it against the beat.</p>
    </div>
    {!lines.length ? <p className="text-sm">Load timed lyrics above to set your targets.</p> : <>
      <div className="grid grid-cols-2" role="group" aria-label="Timing method">
        {['Vocal take', 'Tap practice'].map((label, i) => <button type="button" key={label}
          aria-pressed={tapping === !!i} className={button + (tapping === !!i ? ' bg-ink text-paper' : '')}
          onClick={() => { setError(''); setTapping(!!i); }}>{label}</button>)}
      </div>
      {!tapping ? <div className="space-y-2">
        <p className="text-xs leading-relaxed">Use a solo vocal that starts at the same song time as your backing track. Keep the silence before you sing.</p>
        <label className={button + ' inline-block cursor-pointer bg-ink text-paper mr-2 focus-within:outline focus-within:outline-offset-2 focus-within:outline-ink'}>
          {take ? 'Replace solo vocal' : 'Choose solo vocal'}
          <input type="file" accept="audio/*,.wav,.m4a,.mp3,.flac" className="sr-only"
            disabled={busy} onChange={e => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = '';
              if (file) void analyse(file);
            }} />
        </label>
        {audioFile && <button type="button" className={button} disabled={busy}
          onClick={() => void analyse(audioFile)}>Use loaded audio as solo vocal</button>}
        <p className="text-xs text-mute">Estimates phrase starts from rises in volume within 600 ms of a cue. Instruments and breaths can cause false matches.</p>
        {busy && <p role="status" className="text-xs">Checking your take on this device…</p>}
        {take && <>
          <p className="text-xs break-all font-bold">{take.file.name}</p>
          <audio controls ref={preview} className="w-full" aria-label="Solo vocal playback" onPlay={() => player.current?.pause()} />
        </>}
      </div> : <div className="space-y-3">
        <p className="text-xs">{audioFile ? 'Tap as each line starts. This measures your taps, including your reaction time.' : 'Choose a recording above to practice tapping.'}</p>
        <div className="forge-timing-target">
          <p className="text-xs">{next ? 'LINE ' + (taps.length + 1) + ' / ' + lines.length : 'COMPLETE'}</p>
          <p className="font-serif italic text-3xl my-3 break-words">{next?.text || 'Practice complete'}</p>
          {next && valid && <p className="text-xs">{clock(time)} → {clock(targets[taps.length])}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button + ' bg-ink text-paper touch-manipulation'}
            disabled={!audioFile || !next || !valid}
            onPointerDown={event => { if (event.isPrimary && event.button === 0) tap(); }}
            onClick={event => { if (event.detail === 0) tap(); }}>Tap lyric entry</button>
          <button type="button" className={button} disabled={!audioFile || !next}
            onClick={() => setTaps([...taps, null])}>Skip</button>
          <button type="button" className={button} disabled={!taps.length}
            onClick={() => setTaps(taps.slice(0, -1))}>Undo</button>
          <button type="button" className={button} disabled={!audioFile}
            onClick={() => { setError(''); setTaps([]); seek(Math.max(0, targets[0] - 2)); }}>
            {taps.length ? 'Restart' : 'Start practice'}
          </button>
        </div>
      </div>}
      <div className="grid grid-cols-2 sm:grid-cols-4 text-xs gap-3">
        <label>Tempo (BPM)<input className={control} type="number" inputMode="decimal" placeholder="Off"
          min={20} max={400} step="any" value={bpm} onChange={e => setBpm(e.target.value)} /></label>
        <label>Delay (ms)<input className={control} type="number" placeholder="0"
          min={-5000} max={5000} value={delay} onChange={e => setDelay(e.target.value)} /></label>
        {bpm && <>
          <label>First beat (s)<input className={control} type="number" min={0} max={3600} step="any" inputMode="decimal"
            placeholder="0" value={firstBeat} onChange={e => setFirstBeat(e.target.value)} /></label>
          <label>Grid<select className={control} value={divisions}
            onChange={e => setDivisions(Number(e.target.value) as BeatGrid['divisions'])}>
            <option value={1}>Beat</option><option value={2}>½ beat</option><option value={4}>¼ beat</option>
          </select></label>
        </>}
      </div>
      <p className="text-xs text-mute">{bpm ? 'Targets snap to the nearest grid point at a fixed tempo.' : 'Leave tempo blank for the original lyric cues.'} Positive delay subtracts recording or tap latency.</p>
      {!valid && <p role="alert" className="text-xs">Use 20–400 BPM, a first beat from 0–3600 s and delay within ±5000 ms.</p>}
      {error && <p role="alert" className="text-xs font-bold">{error}</p>}
      {!!rows.length && <>
        <div role="status" className="bg-ink text-paper p-4 text-xs leading-relaxed">
          <p className="font-display text-2xl text-gold uppercase">{scored.length ? signed(offset) + ' average' : 'No clear entries'}</p>
          {scored.length > 0 && <p>{spread} ms mean absolute error · {scored.length}/{rows.length} scored</p>}
          <p>Negative is early. Positive is late. {tapping ? '' : 'Uncertain entries are marked for review and excluded.'}</p>
        </div>
        <p className="text-xs">Tap a line to hear it with a one-second lead-in. The center mark is the target.</p>
        <div className="max-h-80 overflow-y-auto border border-ink/30 divide-y divide-ink/20">
          {rows.map(({ target, deltaMs, review }, i) => <button type="button" key={i}
            className="w-full block text-left p-3 hover:bg-gold/10" onClick={() => listen(i)}>
            <span className="flex flex-wrap justify-between gap-1 text-xs">
              <span>▶ {clock(target)}</span>
              <strong>{deltaMs === null ? (tapping ? 'Skipped' : 'No match') : (review ? 'Review · ' : '') + signed(deltaMs)}</strong>
            </span>
            <span className="block font-serif text-xl break-words">{lines[i]?.text}</span>
            {deltaMs !== null && <span aria-hidden="true" className="block relative h-2 my-2 bg-ink/10">
              <span className="absolute left-1/2 -top-1 w-px h-4 bg-ink" />
              <span className={'absolute h-2 w-2 -translate-x-1/2 ' + (review ? 'bg-mute' : 'bg-blood')}
                style={{ left: Math.max(2, Math.min(98, 50 + deltaMs / 12)) + '%' }} />
            </span>}
          </button>)}
        </div>
      </>}
    </>}
  </div>;
}
