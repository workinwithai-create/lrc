'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';

import { connectEstimate, stemHeadroom, validateTrack } from '@/lib/karaoke-mix';

type Pair<T> = [T, T];
const labels = ['Vocals', 'Instrumental'] as const;
const unity: Pair<number> = [100, 100];

function createMixer(el: HTMLAudioElement) {
  const ctx = new AudioContext();
  const gains = [ctx.createGain(), ctx.createGain()];
  const {dry, center} = connectEstimate(ctx, ctx.createMediaElementSource(el));
  let headroom = 1;
  gains.forEach(g => g.connect(ctx.destination));

  let stems: Pair<AudioBuffer> | null = null;
  let playing: AudioBufferSourceNode[] = [];
  function stop() {
    playing.forEach(n => { n.stop(); n.disconnect(); });
    playing = [];
  }
  function sync() {
    stop();
    if (!stems || el.paused || el.seeking || el.ended || el.readyState < 2) return;
    const when = ctx.currentTime;
    const offset = el.currentTime;
    anchor = when; from = offset;
    playing = stems.map((buffer, i) => {
      const node = ctx.createBufferSource();
      node.buffer = buffer;
      node.playbackRate.value = el.playbackRate;
      node.connect(gains[i]);
      node.start(when, offset);
      return node;
    });
  }
  function resume() {
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
  }
  // Only resync on appreciable drift. Starting two independent media elements
  // lets time accumulate across buffering, rate changes and long recordings.
  let anchor = 0, from = 0;
  function drift() {
    if (!playing.length || el.paused || el.seeking || ctx.state !== 'running') return;
    const expected = from + (ctx.currentTime - anchor) * el.playbackRate;
    if (Math.abs(expected - el.currentTime) > .08) sync();
  }
  const events = { play: resume, timeupdate: drift, playing: sync, pause: stop, waiting: stop, seeking: stop, seeked: sync, ratechange: sync, emptied: stop, ended: stop };
  for (const [event, fn] of Object.entries(events)) el.addEventListener(event, fn);
  function set(g: GainNode, value: number) {
    g.gain.setTargetAtTime(value, ctx.currentTime, .008);
  }
  function levels([voice, band]: Pair<number>) {
    // band * (original - estimated voice) + voice * estimated voice.
    // At equal levels the center path cancels completely.
    set(dry, stems ? 0 : band / 100);
    set(center, stems ? 0 : (voice - band) / 100);
    set(gains[0], headroom * voice / 100 * el.volume * Number(!el.muted));
    set(gains[1], headroom * band / 100 * el.volume * Number(!el.muted));
  }
  return {
    ctx, resume, levels,
    select(pair: Pair<AudioBuffer> | null, values: Pair<number>) {
      if (pair !== stems) headroom = pair ? stemHeadroom(...pair) : 1;
      stems = pair;
      levels(values);
      sync();
    },
    close() {
      stop();
      for (const [event, fn] of Object.entries(events)) el.removeEventListener(event, fn);
      void ctx.close();
    },
  };
}

export default function KaraokeMixer({ player, active, recording }: {
  player: RefObject<HTMLAudioElement | null>; active: boolean; recording: File | string | null;
}) {
  const engine = useRef<ReturnType<typeof createMixer> | null>(null);
  const [levels, setLevels] = useState(unity);
  const [files, setFiles] = useState<Pair<File[]>>([[], []]);
  const [pair, setPair] = useState<Pair<AudioBuffer> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef(0);

  useEffect(() => () => { request.current++; engine.current?.close(); engine.current = null; }, []);
  useEffect(() => {
    request.current++;
    setLevels(unity);
    setFiles([[], []]);
    setPair(null);
    setBusy(false);
    setError('');
    engine.current?.select(null, unity);
  }, [recording]);
  useEffect(() => {
    const el = player.current;
    const mix = engine.current;
    if (!el || !mix) return;
    mix.select(active ? pair : null, active ? levels : unity);
    // Switch sources only on tab or stem changes, never during a slider drag.
  }, [active, pair, player]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = player.current;
    const update = () => engine.current?.levels(active ? levels : unity);
    update();
    el?.addEventListener('volumechange', update);
    return () => el?.removeEventListener('volumechange', update);
  }, [player, levels, active]);

  function start() {
    const mix = engine.current ??= createMixer(player.current!);
    mix.resume();
    return mix;
  }
  function adjust(values: Pair<number>) {
    try {
      start().levels(values);
      setLevels(values);
      setError('');
    } catch { setError('Audio mixing is unavailable in this browser.'); }
  }
  async function load() {
    if (!files[0].length || !files[1].length) return;
    const id = ++request.current;
    setBusy(true);
    setError('');
    try {
      const { ctx } = start();
      const duration = player.current!.duration;
      const all = files.flat();
      if (all.length > 16 || all.some(f => !f.size || f.size > 120 * 1024 * 1024)) {
        throw new Error('Choose up to 16 audio files under 120 MB each.');
      }
      if (new Set(all.map(f => [f.name,f.size,f.lastModified].join(':'))).size !== all.length) {
        throw new Error('The same file is in both groups. Choose separate vocal and instrumental parts.');
      }
      validateTrack(duration, duration);
      const decoded: AudioBuffer[] = [];
      for (const group of files) {
        let sum: AudioBuffer | undefined;
        for (const file of group) {
          const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
          if (id !== request.current) return;
          validateTrack(duration, buffer.duration);
          if (group.length === 1) { sum = buffer; break; }
          sum ??= ctx.createBuffer(2, Math.round(duration * ctx.sampleRate), ctx.sampleRate);
          for (let c = 0; c < 2; c++) {
            const target = sum.getChannelData(c);
            const part = buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1));
            for (let i = 0; i < Math.min(part.length,target.length); i++) target[i] += part[i];
          }
        }
        decoded.push(sum!);
      }
      setPair([decoded[0], decoded[1]]);
      setFiles([[], []]);
    } catch (reason) {
      if (id === request.current) setError(reason instanceof Error ? reason.message : 'Could not read the tracks.');
    } finally { if (id === request.current) setBusy(false); }
  }

  if (!active || !recording) return null;
  return <fieldset className="border border-ink/30 p-3 space-y-2 min-w-0">
    <div className="flex justify-between items-center gap-2 flex-wrap">
      <strong className="text-sm">Karaoke mix</strong>
      <button type="button" className="underline text-xs p-2" onClick={() => adjust(unity)}>Reset levels</button>
    <button type="button" className="bg-ink text-gold text-xs font-bold p-2" onClick={() => adjust([levels[0] ? 0 : 100, levels[1]])}>
      {levels[0] ? (pair ? 'Mute vocals' : 'Reduce center vocals') : 'Bring vocals back'}
    </button>
    </div>
    {labels.map((name, i) => <label key={name} className="block text-sm font-bold">
      <span className="flex justify-between">{name}<output>{levels[i]}%</output></span>
      <input className="block w-full h-8" aria-label={name} type="range" min="0" max="100" value={levels[i]}
        onChange={e => { const next: Pair<number> = [...levels]; next[i] = Number(e.target.value); adjust(next); }}/>
    </label>)}
    <p className="text-xs">{pair ? 'Separate stems · Playback speed also changes stem pitch.' :
      'Stereo estimate · Changes everything in the center, including some instruments. Use separate tracks for a clean vocal mute.'}</p>
    {pair ? <button type="button" className="forge-action" onClick={() => { setPair(null); adjust(unity); }}>Restore original song</button> :
      <details><summary className="cursor-pointer text-sm font-bold py-2">Use separate tracks</summary>
        <p className="text-xs">Choose vocal tracks and either one backing track or several instruments. All must start at the same point. Files stay on this device.</p>
        {labels.map((label,i) => <label key={label} className="block text-xs my-3">{label} stem
          <input type="file" multiple accept="audio/*,.mp3,.wav,.m4a,.flac" disabled={busy} className="block w-full min-w-0 mt-1"
            onChange={e => { const next: Pair<File[]> = [...files]; next[i] = Array.from(e.target.files ?? []); setFiles(next); }}/>
          {files[i].length > 0 && <span>{files[i].length} selected</span>}
        </label>)}
        <button type="button" className="forge-action" disabled={busy || !files[0].length || !files[1].length} onClick={load}>{busy ? 'Opening tracks…' : 'Use stems'}</button>
      </details>}
    {error && <p role="alert" className="text-sm text-blood">{error}</p>}
  </fieldset>;
}
