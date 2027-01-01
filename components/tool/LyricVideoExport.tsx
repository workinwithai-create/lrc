'use client';

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { StemPlayer, Levels } from '@/lib/stem-player';
import type { LrcLine } from '@/lib/lrc-timing';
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
  onBusyChange?: (busy: boolean) => void;
};

const field = 'block w-full min-w-0 mt-1 p-2 border-2 border-ink bg-paper text-base sm:text-sm min-h-11';
const formatName = (mime: string) => mime.startsWith('video/mp4') ? 'MP4' : 'WebM';

export default function LyricVideoExport({
  lines, audioFile, title, playbackTime = 0, clip, active = true, player, stems, levels, loadingStems, onBusyChange,
}: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const rendered = useRef<HTMLVideoElement>(null);
  const job = useRef<AbortController | null>(null);
  const [template, setTemplate] = useState<VideoStyle['template']>('paper');
  const [wide, setWide] = useState(false);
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
  const style = useMemo(() => ({
    template, lead, writing, title: heading.trim() || title, artist: artist.trim(),
  }), [template, lead, writing, heading, title, artist]);
  const range = useClip ? clip : undefined;
  const previewTime = range && (playbackTime < range.start || playbackTime >= range.end)
    ? range.start : playbackTime;

  useEffect(() => {
    const choices = typeof window.MediaRecorder?.isTypeSupported === 'function' &&
      typeof AudioContext === 'function' && canvas.current?.captureStream
      ? recordingFormats(type => MediaRecorder.isTypeSupported(type)) : [];
    setFormats(choices);
    setMime(choices[0] || '');
    return () => { job.current?.abort(); };
  }, []);

  useEffect(() => {
    setHeading(title);
    setArtist('');
  }, [title, audioFile]);
  useEffect(() => { setUseClip(!!clip); }, [clip]);
  useEffect(() => {
    setResult(null);
    setError('');
    return () => { job.current?.abort(); };
  }, [audioFile, stems, levels, lyrics, style, wide, mime, range?.start, range?.end]);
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
    paintVideoFrame(el, lyrics, previewTime, style);
  }, [lyrics, style, previewTime, wide, busy, active]);

  async function exportVideo() {
    const el = canvas.current;
    const audio = stems ?? audioFile;
    if (!el || !audio || !mime || job.current) return;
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
        paint: at => paintVideoFrame(el, lyrics, at, style), progress: setProgress,
      });
      if (controller.signal.aborted) return;
      const format = formatName(blob.type);
      const stem = style.title.toLowerCase().replace(/[^\p{L}\p{N}-]+/gu, '-').slice(0, 60) || 'lyrics';
      const name = stem + (range ? '-hook.' : '-lyrics.') + format.toLowerCase();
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

  return <div className="space-y-4">
    <div className="forge-panel-heading">
      <h3>Lyric video generator</h3>
      <p>{stems ? 'Export uses the current stem volumes and mutes.' : 'Export uses your original audio.'} Press Play above to preview the lyrics.</p>
    </div>
    <div className="grid md:grid-cols-2 items-center gap-5">
      <div className="min-w-0">
        <canvas ref={canvas} width={wide ? 1280 : 720} height={wide ? 720 : 1280}
          className="block h-auto max-w-full mx-auto border-2 border-ink hard-shadow"
          style={{ width: wide ? '100%' : 'min(100%, 29vh, 270px)' }}
          aria-label="Lyric video template preview" />
      </div>
      <fieldset disabled={busy} className="min-w-0 grid sm:grid-cols-2 gap-3 font-mono text-xs">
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
          <select className={field} value={template} onChange={e => setTemplate(e.target.value as VideoStyle['template'])}>
            <option value="paper">Vintage notebook</option>
            <option value="midnight">Midnight stage</option>
            <option value="poster">Gig poster</option>
          </select>
        </label>
        <label>Frame
          <select className={field} value={wide ? 'wide' : 'vertical'} onChange={e => setWide(e.target.value === 'wide')}>
            <option value="vertical">9:16 Shorts</option>
            <option value="wide">16:9 YouTube</option>
          </select>
        </label>
        <label>Reveal
          <select className={field} value={writing ? 'pen' : 'line'} onChange={e => setWriting(e.target.value === 'pen')}>
            <option value="pen">Handwriting</option>
            <option value="line">Whole line</option>
          </select>
        </label>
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
    <div className="flex items-center flex-wrap gap-3">
      {busy ? <>
        <button type="button" className="border-2 border-ink p-3 font-bold text-sm" onClick={() => job.current?.abort()}>Cancel render</button>
        <progress max={100} value={progress} aria-label="Video rendering progress" className="max-w-full accent-blood" />
        <span className="font-mono text-sm">{progress}%</span>
      </> : <button type="button" className="bg-blood text-paper px-5 py-3 font-mono font-bold text-sm disabled:opacity-40"
        disabled={loadingStems || (!audioFile && !stems) || !lyrics.length || !mime} onClick={() => void exportVideo()}>
        Export {mime && formatName(mime)} video
      </button>}
      <span className="font-mono text-xs">{wide ? '1280 × 720' : '720 × 1280'} · {range ? 'Hook' : 'Full song'}</span>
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
