'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';

type Pair<T> = [T, T];
const labels = ['Vocals', 'Instrumental'] as const;
const unity: Pair<number> = [100, 100];

function createMixer(el: HTMLAudioElement) {
  const ctx = new AudioContext();
  const input = ctx.createMediaElementSource(el);
  const dry = ctx.createGain();
  const center = ctx.createGain();
  const gains = [ctx.createGain(), ctx.createGain()];
  const mono = ctx.createGain();
  mono.channelCount = 1;
  mono.channelCountMode = 'explicit';
  const low = ctx.createBiquadFilter();
  low.type = 'highpass';
  low.frequency.value = 140;
  const high = ctx.createBiquadFilter();
  high.type = 'lowpass';
  high.frequency.value = 6500;
  center.gain.value = 0;
  input.connect(dry).connect(ctx.destination);
  input.connect(mono).connect(low).connect(high).connect(center).connect(ctx.destination);
  gains.forEach(g => g.connect(ctx.destination));

  let stems: AudioBuffer[] | null = null;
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
  const events = { play: resume, playing: sync, pause: stop, waiting: stop, seeking: stop, seeked: sync, ratechange: sync, emptied: stop, ended: stop };
  for (const [event, fn] of Object.entries(events)) el.addEventListener(event, fn);
  function set(g: GainNode, value: number) {
    g.gain.setTargetAtTime(value, ctx.currentTime, .008);
  }
  function levels([voice, band]: Pair<number>) {
    // band * (original - estimated voice) + voice * estimated voice.
    // At equal levels the center path cancels completely.
    set(dry, stems ? 0 : band / 100);
    set(center, stems ? 0 : (voice - band) / 100);
    set(gains[0], voice / 100 * el.volume * Number(!el.muted));
    set(gains[1], band / 100 * el.volume * Number(!el.muted));
  }
  return {
    ctx, resume, levels,
    select(pair: AudioBuffer[] | null, values: Pair<number>) {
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
  player: RefObject<HTMLAudioElement | null>; active: boolean; recording: File | null;
}) {
  const engine = useRef<ReturnType<typeof createMixer> | null>(null);
  const [levels, setLevels] = useState(unity);
  const [files, setFiles] = useState<Pair<File | null>>([null, null]);
  const [pair, setPair] = useState<AudioBuffer[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef(0);

  useEffect(() => () => { engine.current?.close(); engine.current = null; }, []);
  useEffect(() => {
    request.current++;
    setLevels(unity);
    setFiles([null, null]);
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
    if (!files[0] || !files[1]) return;
    const id = ++request.current;
    setBusy(true);
    setError('');
    try {
      const { ctx } = start();
      const duration = player.current!.duration;
      if (duration > 600 || files.some(f => f!.size > 120 * 1024 * 1024)) throw new Error();
      const decoded: AudioBuffer[] = [];
      for (const file of files) {
        const buffer = await ctx.decodeAudioData(await file!.arrayBuffer());
        if (id !== request.current) return;
        if (Math.abs(buffer.duration - duration) > .5) throw new Error();
        decoded.push(buffer);
      }
      setPair(decoded);
    } catch {
      if (id === request.current) setError('Choose two playable stems with the same duration as the song (within 0.5 s), up to 10 minutes and 120 MB each.');
    } finally { if (id === request.current) setBusy(false); }
  }

  if (!active || !recording) return null;
  return <fieldset className="border border-ink/30 p-3 space-y-2 min-w-0">
    <div className="flex justify-between items-center">
      <strong className="text-sm">Karaoke mix</strong>
      <button type="button" className="underline text-xs p-2" onClick={() => adjust(unity)}>Reset levels</button>
    </div>
    {labels.map((name, i) => <label key={name} className="block text-sm font-bold">
      <span className="flex justify-between">{name}<output>{levels[i]}%</output></span>
      <input className="block w-full h-8" aria-label={name} type="range" min="0" max="100" value={levels[i]}
        onChange={e => { const next: Pair<number> = [...levels]; next[i] = Number(e.target.value); adjust(next); }}/>
    </label>)}
    <p className="text-xs">{pair ? 'Separate stems · Playback speed also changes stem pitch.' :
      'Estimated from the mix. Lowering vocals can also quiet centered instruments. For clean separation, use stems.'}</p>
    {pair ? <button type="button" className="forge-action" onClick={() => { setPair(null); adjust(unity); }}>Restore original song</button> :
      <details><summary className="cursor-pointer text-sm font-bold py-2">Use separate tracks</summary>
        <p className="text-xs">Choose two files starting at the same point as this recording. They stay on your device.</p>
        {labels.map((label,i) => <label key={label} className="block text-xs my-3">{label} stem
          <input type="file" accept="audio/*,.mp3,.wav,.m4a,.flac" disabled={busy} className="block w-full mt-1"
            onChange={e => { const next: Pair<File|null> = [...files]; next[i] = e.target.files?.[0] ?? null; setFiles(next); }}/>
          {files[i] && <span>{files[i]?.name}</span>}
        </label>)}
        <button type="button" className="forge-action" disabled={busy || !files[0] || !files[1]} onClick={load}>{busy ? 'Opening tracks…' : 'Use stems'}</button>
      </details>}
    {error && <p role="alert" className="text-sm text-blood">{error}</p>}
  </fieldset>;
}
