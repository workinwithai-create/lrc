'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { commonDuration, StemPlayer, type Levels } from '@/lib/stem-player';
import { clock } from './Karaoke';

const names = ['Vocals', 'Instrumental'] as const;
const defaults: Levels = [{ volume: 100, muted: false }, { volume: 100, muted: false }];
type Track = { file: File; buffer: AudioBuffer };
type Pair = [Track | null, Track | null];

export function useStemMixer(original: File | null) {
  const [tracks, setTracks] = useState<Pair>([null, null]);
  const [levels, setLevels] = useState(defaults);
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const request = useRef(0);

  function clear() {
    ++request.current;
    setLoading(false);
    setError('');
    setTracks([null, null]);
    setLevels(defaults);
    setEnabled(true);
  }

  useEffect(() => {
    clear();
    return () => { ++request.current; };
  }, [original]);

  const player = useMemo(() => {
    const [voice, band] = tracks;
    if (!voice || !band) return null;
    return new StemPlayer({ buffers: [voice.buffer, band.buffer], levels: defaults });
  }, [tracks]);
  useEffect(() => () => player?.dispose(), [player]);
  useEffect(() => { player?.setLevels(levels); }, [player, levels]);

  async function load(index: number, file: File) {
    const id = ++request.current;
    setError('');
    setLoading(true);
    try {
      if (!file.size) throw new Error('Choose a nonempty stem.');
      const other = tracks[1 - index];
      if (other && file.name === other.file.name && file.size === other.file.size &&
          file.lastModified === other.file.lastModified) throw new Error('Choose two different stems.');
      const decoder = new OfflineAudioContext(2, 1, 44100);
      const buffer = await decoder.decodeAudioData(await file.arrayBuffer());
      if (id !== request.current) return;
      if (other) commonDuration(buffer.duration, other.buffer.duration);
      const next: Pair = [...tracks];
      next[index] = { file, buffer };
      setTracks(next);
      setEnabled(true);
    } catch (reason) {
      if (id === request.current) setError(reason instanceof Error && reason.name === 'Error'
        ? reason.message : 'Could not decode that stem. Try a WAV or MP3.');
    } finally {
      if (id === request.current) setLoading(false);
    }
  }
  return { tracks, levels, setLevels, player, enabled, setEnabled, loading, load, clear, error };
}

type Props = {
  mixer: ReturnType<typeof useStemMixer>;
  original: File | null;
  busy: boolean;
  time: number;
  playing: boolean;
  toggle: () => void;
  scrub: (seconds: number) => void;
};

export default function StemMixer({ mixer, original, busy, time, playing, toggle, scrub }: Props) {
  const { tracks, levels, player, enabled, setEnabled, loading, load, clear, error } = mixer;
  const [open, setOpen] = useState(false);
  const active = enabled && player;
  function change(index: number, patch: Partial<Levels[number]>) {
    const next: Levels = [...levels];
    next[index] = { ...next[index], ...patch };
    mixer.setLevels(next);
  }

  return <fieldset disabled={busy} className="forge-mixer min-w-0">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong className="inline-flex items-center gap-2 text-sm">
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" fill="none" strokeLinecap="round" className="text-gold">
          <path d="M4 3v10m0 4v4M12 3v4m0 4v10M20 3v8m0 4v6"/>
          <circle cx="4" cy="15" r="2"/><circle cx="12" cy="9" r="2"/><circle cx="20" cy="13" r="2"/>
        </svg>Karaoke mixer
      </strong>
      <button type="button" className="forge-stem-toggle"
        aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide stems' : player ? 'Change stems' : 'Add stems'}
      </button>
    </div>
    {open && <div className="space-y-2 pb-2">
      <p className="text-xs">Choose two files that start together and run the same length. Stems stay on this device for this session.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {names.map((name, i) => <label key={name} className="forge-input">
          <span>{name}</span>
          <span>{tracks[i]?.file.name || 'Choose audio file'}</span>
          <input className="sr-only" type="file" aria-label={name + ' stem'} disabled={loading}
            accept="audio/*,.mp3,.wav,.m4a,.flac" onChange={e => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void load(i, file);
            }} />
        </label>)}
      </div>
      {(tracks.some(Boolean) || loading) && <button type="button" className="min-h-11 text-xs underline" onClick={clear}>Remove stems</button>}
    </div>}
    {loading && <p role="status" className="text-xs">Decoding audio…</p>}
    {error && <p role="alert" className="text-xs text-blood">{error}</p>}
    {!player && tracks.some(Boolean) && <p className="text-xs">Add the {tracks[0] ? 'instrumental' : 'vocal'} stem to start mixing.</p>}
    {player && original && <div className="forge-switch">
      {['Original', 'Stem mix'].map((name, i) => <button type="button" key={name} aria-pressed={enabled === !!i}
        className={'forge-action flex-1 ' + (enabled === !!i ? 'forge-primary' : '')}
        onClick={() => setEnabled(!!i)}>{name}</button>)}
    </div>}
    {active && <>
      <div className="grid sm:grid-cols-2 gap-x-6">
        {names.map((name, i) => <div className="min-w-0 flex items-center gap-3" key={name}>
          <label className="block flex-1 min-w-0 text-xs font-bold pt-2">
            <span className="flex justify-between">{name}<span>{levels[i].volume}%</span></span>
            <input type="range" className="block w-full h-11" aria-label={name + ' volume'} min={0} max={100}
              value={levels[i].volume} onChange={e => change(i, { volume: Number(e.target.value) })}/>
          </label>
          <button type="button" aria-label={'Mute ' + name.toLowerCase()} aria-pressed={levels[i].muted}
            className={'forge-action ' + (levels[i].muted ? 'forge-primary' : '')}
            onClick={() => change(i, { muted: !levels[i].muted })}>{levels[i].muted ? 'Muted' : 'Mute'}</button>
        </div>)}
      </div>
      <div className="flex items-center gap-3 border-t border-ink/20 pt-2">
        <button type="button" className="forge-action forge-primary forge-play w-20" onClick={toggle}>
          <svg viewBox="0 0 14 14" width="13" height="13" fill="currentColor" aria-hidden="true">
            <path d={playing ? 'M2 1h4v12H2zM8 1h4v12H8z' : 'M2 1v12l11-6z'}/>
          </svg>{playing ? 'Pause' : 'Play'}
        </button>
        <input type="range" className="flex-1 min-w-0 h-11" aria-label="Seek stem mix" min={0} step={.01}
          max={player.duration} value={time} onChange={e => scrub(Number(e.target.value))}/>
        <span className="text-xs tabular-nums">{clock(time)} / {clock(player.duration)}</span>
      </div>
    </>}
  </fieldset>;
}
