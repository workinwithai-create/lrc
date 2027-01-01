'use client';

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { clock } from './Karaoke';
import { gain, type StemPlayer, type Levels } from '@/lib/stem-player';
import { karaokeCues, type LrcLine } from '@/lib/lrc-timing';
import { paintKaraoke } from '@/lib/karaoke-video';
import { lyricLines } from '@/lib/song-features';
import { paintVideoFrame, type VideoStyle } from '@/lib/video-frame';
import { recordingFormats, recordLyricVideo, type ClipRange } from '@/lib/video-recording';

type Props = {
  lines: LrcLine[];
  audioFile: File | null;
  title: string;
  playbackTime?: number;
  clip?: ClipRange;
  active?: boolean;
  player?: RefObject<HTMLAudioElement | StemPlayer | null>;
  stems?: StemPlayer | null;
  levels?: Levels;
  loadingStems?: boolean;
  karaokeRequest?: number;
  duration?: number;
  playing?: boolean;
  artistName?: string;
  onGuideLevel?: (volume: number) => void;
  onBusyChange?: (busy: boolean) => void;
};

const field = 'block w-full min-w-0 mt-1 p-2 border-2 border-ink bg-paper text-base sm:text-sm min-h-11';
const formatName = (mime: string) => mime.startsWith('video/mp4') ? 'MP4' : 'WebM';

export default function LyricVideoExport({
  karaokeRequest = 0, duration = 0, playing, artistName = '', onGuideLevel,
  lines, audioFile, title, playbackTime = 0, clip, active = true, player, stems, levels, loadingStems, onBusyChange,
}: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const rendered = useRef<HTMLVideoElement>(null);
  const job = useRef<AbortController | null>(null);
  const [template, setTemplate] = useState<VideoStyle['template'] | 'karaoke'>('paper');
  const [backdrop, setBackdrop] = useState<HTMLImageElement | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const karaoke = template === 'karaoke';
  const videoPanel = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState('vertical');
  const wide = frame !== 'vertical';
  const fullHD = frame === 'hd';
  const width = fullHD ? 1920 : wide ? 1280 : 720;
  const height = fullHD ? 1080 : wide ? 720 : 1280;
  const [lead, setLead] = useState(-.3);
  const [writing, setWriting] = useState(true);
  const [heading, setHeading] = useState(title);
  const [artist, setArtist] = useState('');
  const [useClip, setUseClip] = useState(!!clip);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(0);
  const [formats, setFormats] = useState<string[] | null>(null);
  const [mime, setMime] = useState('');
  const [result, setResult] = useState<{ url: string; name: string; format: string } | null>(null);

  const lyrics = useMemo(() => lyricLines(lines).sort((a, b) => a.seconds - b.seconds), [lines]);
  const singing = useMemo(() => lyrics.map((line, i) => ({
    ...line, cues: karaokeCues(line, lyrics[i+1]?.seconds ?? (duration || Infinity)),
  })), [lyrics, duration]);
  const voice = stems && levels ? Math.round(gain(levels[0]) * 100) : null;
  const backing = stems && levels ? Math.round(gain(levels[1]) * 100) : null;
  const silent = voice === 0 && backing === 0;
  const style = useMemo(() => ({
    template, lead, writing, duration, backdrop, title: heading.trim() || title, artist: artist.trim(),
  }), [template, lead, writing, duration, backdrop, heading, title, artist]);
  const range = useClip ? clip : undefined;
  const previewTime = range && (playbackTime < range.start || playbackTime >= range.end)
    ? range.start : playbackTime;

  function chooseTemplate(value: typeof template) {
    setTemplate(value);
    if (value === 'karaoke') {
      setFrame('hd');
      setLead(0);
    }
  }

  useEffect(() => {
    if (!karaokeRequest) return;
    chooseTemplate('karaoke');
    setUseClip(false);
    setSettingsOpen(false);
    const id = requestAnimationFrame(() => videoPanel.current?.scrollIntoView({ block: 'start' }));
    return () => cancelAnimationFrame(id);
  }, [karaokeRequest]);

  useEffect(() => {
    if (!karaoke || backdrop || imageFailed) return;
    const image = new Image();
    const timeout = window.setTimeout(() => setImageFailed(true), 8000);
    image.onload = () => setBackdrop(image);
    image.onerror = () => setImageFailed(true);
    image.src = '/karaoke-stage.webp';
    return () => {
      clearTimeout(timeout);
      image.onload = image.onerror = null;
    };
  }, [karaoke, backdrop, imageFailed]);

  function draw(el: HTMLCanvasElement, at: number) {
    if (style.template === 'karaoke') {
      const ctx = el.getContext('2d');
      if (ctx) paintKaraoke(ctx, at, { ...style, lines: singing });
    } else {
      paintVideoFrame(el, lyrics, at, { ...style, template: style.template });
    }
  }

  useEffect(() => {
    const choices = typeof window.MediaRecorder?.isTypeSupported === 'function' &&
      typeof AudioContext === 'function' && canvas.current?.captureStream
      ? recordingFormats(type => MediaRecorder.isTypeSupported(type), fullHD) : [];
    setFormats(choices);
    setMime(old => choices.find(m => old && formatName(m) === formatName(old)) || choices[0] || '');
    return () => { job.current?.abort(); };
  }, [fullHD]);

  useEffect(() => {
    setHeading(title);
    setArtist(artistName);
  }, [title, audioFile, artistName]);
  useEffect(() => { setUseClip(!!clip); }, [clip]);
  useEffect(() => {
    setResult(null);
    setError('');
    return () => { job.current?.abort(); };
  }, [audioFile, stems, levels, lyrics, style, frame, mime, range?.start, range?.end]);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);

  useEffect(() => {
    const audio = player?.current;
    if (!active) rendered.current?.pause();
    if (!active || !audio) return;
    const start = () => {
      rendered.current?.pause();
      if (range && (audio.currentTime < range.start || audio.currentTime >= range.end)) {
        audio.currentTime = range.start;
      }
    };
    audio.addEventListener('play', start);
    return () => audio.removeEventListener('play', start);
  }, [active, player, range]);

  useEffect(() => {
    const audio = player?.current;
    if (!active || !range || !audio || audio.paused || audio.seeking) return;
    if (audio.currentTime >= range.end) audio.pause();
    if (audio.currentTime < range.start || audio.currentTime >= range.end) audio.currentTime = range.start;
  }, [active, player, playbackTime, range]);

  useEffect(() => {
    const el = canvas.current;
    if (!el || busy || !active) return;
    draw(el, previewTime);
  }, [lyrics, style, previewTime, frame, busy, active]);

  async function exportVideo() {
    const el = canvas.current;
    const audio = stems ?? audioFile;
    if (!el || !audio || !mime || job.current || silent || loadingStems) return;
    const controller = new AbortController();
    job.current = controller;
    onBusyChange?.(true);
    setBusy(true);
    setError('');
    setProgress(0);
    setResult(null);
    try {
      const blob = await recordLyricVideo({
        canvas: el, audio, clip: range, mime, signal: controller.signal,
        paint: at => draw(el, at), progress: setProgress,
      });
      if (controller.signal.aborted) return;
      const format = formatName(blob.type);
      const stem = style.title.toLowerCase().replace(/[^\p{L}\p{N}-]+/gu, '-').slice(0, 60) || 'lyrics';
      const mix = voice === null ? '' : voice ? '-guide-' + voice + 'pct' : '-instrumental';
      const name = stem + (range ? '-hook' : karaoke ? '-karaoke' : '-lyrics') + mix + '.' + format.toLowerCase();
      const url = URL.createObjectURL(blob);
      setResult({ url, name, format });
      // Keep the link available if the phone blocks automatic downloads.
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      link.click();
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : 'Could not export video. Try another format.');
      }
    } finally {
      job.current = null;
      setBusy(false);
      onBusyChange?.(false);
    }
  }

  return <div ref={videoPanel} className="space-y-4 scroll-mt-3">
    <div className="forge-panel-heading">
      <h3>{karaoke ? 'Karaoke Night' : 'Lyric video generator'}</h3>
      <p>{stems ? 'Preview the mix you’ll hear in the video.' : 'Press Play above to preview with the original audio.'}</p>
    </div>
    <div className="grid md:grid-cols-2 items-center gap-5">
      <div className="min-w-0">
        <canvas ref={canvas} width={width} height={height}
          className="block h-auto max-w-full mx-auto border-2 border-ink hard-shadow"
          style={{ width: wide ? '100%' : 'min(100%, 29vh, 270px)' }}
          aria-label="Lyric video template preview" />
      </div>
      {karaoke && <button type="button" className="md:hidden min-h-11 text-sm font-bold border-y border-ink/40"
        aria-expanded={settingsOpen} onClick={() => setSettingsOpen(open => !open)}>
        {settingsOpen ? 'Hide video settings' : 'Video settings · ' + height + 'p'} {settingsOpen ? '−' : '+'}
      </button>}
      <fieldset disabled={busy} className={'min-w-0 sm:grid-cols-2 gap-3 font-mono text-xs ' +
        (karaoke && !settingsOpen ? 'hidden md:grid' : 'grid')}>
        {clip && <label className="sm:col-span-2">Render range
          <select className={field} value={useClip ? 'hook' : 'full'} onChange={e => setUseClip(e.target.value === 'hook')}>
            <option value="hook">Hook · {clip.start.toFixed(1)}–{clip.end.toFixed(1)} s</option>
            <option value="full">Full song</option>
          </select>
        </label>}
        <label>Video title
          <input className={field} maxLength={90} value={heading} placeholder={title} onChange={e => setHeading(e.target.value)} />
        </label>
        <label>Artist
          <input className={field} maxLength={70} value={artist} placeholder="Optional" onChange={e => setArtist(e.target.value)} />
        </label>
        <label>Style
          <select className={field} value={template} onChange={e => chooseTemplate(e.target.value as typeof template)}>
            <option value="karaoke">Karaoke Night</option>
            <option value="paper">Vintage notebook</option>
            <option value="midnight">Midnight stage</option>
            <option value="poster">Gig poster</option>
          </select>
        </label>
        <label>Frame
          <select className={field} value={frame} onChange={e => setFrame(e.target.value)}>
            <option value="vertical">9:16 Shorts</option>
            <option value="wide">16:9 YouTube · 720p</option>
            <option value="hd">16:9 YouTube · 1080p</option>
          </select>
        </label>
        {karaoke ? <p className="self-center leading-relaxed">Gold word highlighting with a count-in. Lines without word cues use estimated timing.</p> : <label>Reveal
          <select className={field} value={writing ? 'pen' : 'line'} onChange={e => setWriting(e.target.value === 'pen')}>
            <option value="pen">Handwriting</option>
            <option value="line">Whole line</option>
          </select>
        </label>}
        <label>Lyric offset
          <select className={field} value={lead} onChange={e => setLead(Number(e.target.value))}>
            <option value={-.5}>0.5 s early</option>
            <option value={-.3}>0.3 s early</option>
            <option value={0}>On the lyric</option>
            <option value={.3}>0.3 s late</option>
          </select>
        </label>
        {formats && formats.length > 1 && <label className="sm:col-span-2">File format
          <select className={field} value={mime} onChange={e => setMime(e.target.value)}>
            {formats.map(type => <option value={type} key={type}>{formatName(type)}</option>)}
          </select>
        </label>}
      </fieldset>
    </div>
    {stems && voice !== null && onGuideLevel ?
      <fieldset disabled={busy || loadingStems} className="min-w-0 border-2 border-ink p-3 sm:p-4">
        <div className="flex items-center flex-wrap justify-between gap-2">
          <strong className="text-lg">Guide vocal · {voice}%</strong>
          <span className="text-xs">Backing · {backing}%</span>
        </div>
        <p className="text-sm mt-1">Try 30% to sing along or 0% for backing only.</p>
        <input type="range" className="block w-full h-11" min={0} max={100} step={1}
          aria-label="Guide vocal level" aria-valuetext={voice + '%'} value={voice}
          onChange={e => onGuideLevel(Number(e.target.value))}/>
        <div className="grid grid-cols-6 sm:grid-cols-5 gap-1.5">
          {[0, 15, 30, 50, 100].map((n, i) => <button type="button" key={n}
            className={'border border-ink p-1 min-h-11 font-bold text-xs sm:col-span-1 ' +
              (i < 3 ? 'col-span-2 ' : 'col-span-3 ') + (voice === n ? 'bg-ink text-paper' : '')}
            aria-pressed={voice === n} onClick={() => onGuideLevel(n)}>
            {['Off', 'Faint', 'Practice', 'Half', 'Full'][i]} {n}%
          </button>)}
        </div>
        <div className="flex items-center flex-wrap gap-3 mt-3">
          <button type="button" className="forge-action forge-primary" onClick={() => {
            if (!stems.paused) { stems.pause(); return; }
            const start = range?.start ?? 0;
            const first = lyrics.find(l => l.seconds >= start && l.seconds < (range?.end ?? duration));
            if (first && (stems.currentTime < first.seconds - 1 || stems.ended)) {
              stems.currentTime = Math.max(start, first.seconds - .75);
            }
            void stems.play().catch(() => setError('Press preview again to start audio.'));
          }}>{playing ? 'Pause preview' : 'Preview mix'}</button>
          <span className="text-xs tabular-nums">{clock(previewTime)} / {clock(range?.end ?? duration)}</span>
        </div>
        {silent && <p role="alert" className="mt-2 text-sm">Both tracks are silent. Turn up a track before exporting.</p>}
        {backing === 0 && !silent && <p className="mt-2 text-sm">Vocals only. Raise or unmute the instrumental above to hear the backing.</p>}
      </fieldset> :
      <p className="text-sm border-l-4 border-gold p-3">To adjust the guide vocal, choose <b>Stem mix</b> in the mixer above. If you only have the original, use <b>Add stems</b> to load separate vocal and instrumental files.</p>}
    {imageFailed && karaoke && <p role="status" className="text-sm">The stage image could not load. Your video will use a dark background.</p>}
    <div className="flex items-center flex-wrap gap-3">
      {busy ? <>
        <button type="button" className="border-2 border-ink p-3 font-bold text-sm" onClick={() => job.current?.abort()}>Cancel render</button>
        <progress max={100} value={progress} aria-label="Video rendering progress" className="max-w-full accent-blood" />
        <span className="font-mono text-sm">{progress}%</span>
      </> : <button type="button" className="bg-blood text-paper px-5 py-3 font-mono font-bold text-sm disabled:opacity-40"
        disabled={silent || (karaoke && !backdrop && !imageFailed) || loadingStems || (!audioFile && !stems) || !lyrics.length || !mime} onClick={() => void exportVideo()}>
        Export {mime && formatName(mime)} video
      </button>}
      <span className="font-mono text-xs">{width} × {height} · {range ? 'Hook' : 'Full song'}</span>
    </div>
    {formats?.length === 0
      ? <p role="status">Video recording is unavailable here. Try a recent version of Chrome or Safari.</p>
      : <p className="text-xs text-mute leading-relaxed">
        {mime && !formats?.some(f => f.startsWith('video/mp4')) && 'This browser offers WebM only. '}
        Audio plays during export. Keep this tab visible and the screen awake for the entire render.
      </p>}
    {error && <p role="alert" className="border-l-4 border-blood bg-gold/15 p-3 text-sm">{error}</p>}
    {result && <div className="p-3 border-2 border-ink space-y-3">
      <p role="status" className="text-sm">Your {result.format} is ready. Check the sync before posting.</p>
      <video ref={rendered} src={result.url} onPlay={() => player?.current?.pause()}
        playsInline controls preload="metadata" aria-label="Rendered lyric video" className="block max-h-80 w-full bg-ink" />
      <a download={result.name} href={result.url} className="inline-block bg-ink text-paper p-3 font-bold text-sm">Save {result.format} video</a>
    </div>}
  </div>;
}
