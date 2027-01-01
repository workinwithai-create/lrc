'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { serializeLrc, workshopLrc, type LrcDocument } from '@/lib/lrc-timing';
import { detectHooks, detectSections, lyricLines, type SongSection } from '@/lib/song-features';
import { withGuideLevel } from '@/lib/stem-player';
import type { Clip } from '@/lib/hook-audio';
import StemMixer, { useStemMixer } from './StemMixer';
import Karaoke, { clock } from './Karaoke';
import LyricVideoExport from './LyricVideoExport';
import TimingCoach from './TimingCoach';
import HookExtractor from './HookExtractor';
import SongMap from './SongMap';

type Feature = 'karaoke'|'video'|'timing'|'snippets'|'structure';
type Props = { loadingAudio?: boolean; onLocalAudio?: (file: File) => void; initialLrc?: string; initialAudio?: File | null; initialTab?: Feature };
const tabs: {key: Feature; title: string; icon: string; hint: string}[] = [
  { key:'karaoke', title:'Karaoke', icon:'M9 5a3 3 0 1 1 6 0v6a3 3 0 1 1-6 0z M5 10v1a7 7 0 1 0 14 0v-1 M12 18v4 M8 22h8',
    hint:'Choose timed lyrics and a recording to sing along. Add stems to control the vocals and backing separately.' },
  { key:'video', title:'Video', icon:'M3 4h18v16H3z M10 9l5 3-5 3z',
    hint:'Choose a video style and preview your mix. For adjustable guide vocals, add separate vocal and instrumental stems.' },
  { key:'timing', title:'Timing', icon:'M3 10v4 M7.5 6v12 M12 2v20 M16.5 7v10 M21 10v4',
    hint:'Measure how early or late you sing each line using a solo vocal take.' },
  { key:'snippets', title:'Hooks', icon:'M9 6a3 3 0 1 0-6 0 3 3 0 1 0 6 0 M9 18a3 3 0 1 0-6 0 3 3 0 1 0 6 0 M8 8l13 13 M8 16L21 3',
    hint:'Find repeated phrases and cut a 15–30 second hook for a short video.' },
  { key:'structure', title:'Map', icon:'M3 5h18v14H3z M8 5v14 M16 5v14',
    hint:'Find sections, move the boundaries and save an arrangement for INK.' },
];

function readLyrics(raw: string): LrcDocument & { error?: string } {
  try {
    const doc = workshopLrc(raw);
    if (!raw || doc.lines.length) return doc;
  } catch (error) {
    return { lines: [], metadata: [], error: String(error instanceof Error ? error.message : error) };
  }
  return { lines: [], metadata: [], error: 'No timestamps found. Choose an LRC with line times like [00:12.50].' };
}

export default function FeatureStudio({initialLrc='', initialAudio=null, initialTab='karaoke', loadingAudio, onLocalAudio}: Props) {
  const [lyrics, setLyrics] = useState({raw: initialLrc, name: ''});
  const [audio, setAudio] = useState<File | null>(initialAudio);
  const [activeTab, setActiveTab] = useState(initialTab);
  const [time, setTime] = useState(0);
  const [originalDuration, setDuration] = useState(0);
  const [loop, setLoop] = useState<number | null>(null);
  const [preview, setPreview] = useState<Clip | null>(null);
  const [karaokeRequest, setKaraokeRequest] = useState(0);
  const [videoClip, setVideoClip] = useState<Clip>();
  const [edits, setEdits] = useState<SongSection[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState(0);
  const [changing, setChanging] = useState(false);
  const [rate, setRate] = useState(1);
  const player = useRef<HTMLAudioElement>(null);
  const mixer = useStemMixer(audio);
  const mixTab = activeTab === 'karaoke' || activeTab === 'video';
  const stems = mixTab && mixer.enabled ? mixer.player : null;
  const duration = stems?.duration ?? originalDuration;
  const transport = useMemo(() => stems ? { current: stems } : player, [stems]);
  const [playing, setPlaying] = useState(false);
  const request = useRef(0);
  const panelId = useId();
  const tabIndex = tabs.findIndex(t => t.key === activeTab);
  const doc = useMemo(() => readLyrics(lyrics.raw), [lyrics.raw]);
  const spoken = useMemo(() => lyricLines(doc.lines), [doc]);
  const sections = useMemo(() => edits ?? detectSections(doc.lines, duration), [doc, duration, edits]);
  const hooks = useMemo(() => detectHooks(doc.lines, duration, sections), [doc, duration, sections]);
  const title = doc.metadata.find(x => /^\[ti:/i.test(x))?.slice(4,-1).trim()
    || (lyrics.name || audio?.name || '').replace(/\.[^.]+$/, '') || 'My song';

  useEffect(() => { setLyrics({raw: initialLrc, name: ''}); }, [initialLrc]);
  useEffect(() => { setAudio(initialAudio); }, [initialAudio]);
  useEffect(() => {
    const el = player.current!;
    setDuration(0);
    if (!audio) return;
    const url = URL.createObjectURL(audio);
    el.src = url;
    return () => {
      el.pause();
      el.removeAttribute('src');
      el.load();
      URL.revokeObjectURL(url);
    };
  }, [audio]);
  useEffect(() => {
    const el = player.current!;
    if (stems) {
      stems.pause();
      stems.setLoop(undefined, 0);
      stems.playbackRate = 1;
    }
    el.pause();
    if (el.readyState) el.currentTime = 0;
    el.playbackRate = 1;
    setRate(1);
    setTime(0);
    setLoop(null);
    setPreview(null);
    setKaraokeRequest(0);
    setVideoClip(undefined);
    setEdits(null);
    setBusy(false);
    setChanging(false);
    setSession(n => n + 1);
  }, [audio, doc]);

  // Keep the original File and its media element intact while auditioning a mix.
  useEffect(() => {
    const el = transport.current!;
    setPlaying(false);
    setLoop(null);
    setPreview(null);
    if (stems && player.current!.readyState) stems.setLoop(undefined, player.current!.currentTime);
    setTime(el.currentTime);
    return () => {
      el.pause();
      const original = player.current;
      if (stems && original?.readyState) original.currentTime = Math.min(original.duration, stems.currentTime);
    };
  }, [transport, stems]);

  useEffect(() => {
    if (stems) stems.playbackRate = rate;
    else player.current!.playbackRate = rate;
  }, [stems, rate]);

  // Use the media clock for every tool. The native timeupdate event alone is
  // too infrequent for short words and the end of a bounded preview.
  useEffect(() => {
    const el = transport.current!;
    let frame = 0;
    let last = -1;
    const section = loop !== null ? sections[loop] : undefined;
    function update() {
      if (el.seeking) return;
      if (preview && (el.currentTime >= preview.end || el.ended)) {
        el.pause();
        if (!el.ended) el.currentTime = preview.end;
        setPreview(null);
      } else if (!stems && section && (el.currentTime >= section.end || el.ended)) {
        const repeat = el.ended;
        el.currentTime = section.start;
        if (repeat) void el.play().catch(() => setError('Press Play to resume the loop.'));
      }
      if (el.paused || el.currentTime < last || el.currentTime - last >= .033) {
        last = el.currentTime;
        setTime(last);
      }
    }
    function tick() {
      update();
      if (!el.paused) frame = requestAnimationFrame(tick);
    }
    function stopped() {
      setPlaying(false);
      update();
    }
    function start() {
      setPlaying(true);
      cancelAnimationFrame(frame);
      tick();
    }
    function onSeek() {
      setTime(el.currentTime);
      if (stems) return; // Stem scrubbing handles the loop synchronously.
      const range = preview ?? section;
      if (range && (el.currentTime < range.start - .02 || el.currentTime > range.end + .02)) {
        setPreview(null);
        setLoop(null);
      }
    }
    el.addEventListener('play', start);
    el.addEventListener('seeked', onSeek);
    el.addEventListener('timeupdate', update);
    el.addEventListener('ended', stopped);
    el.addEventListener('pause', stopped);
    if (!el.paused) start();
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('play', start);
      el.removeEventListener('seeked', onSeek);
      el.removeEventListener('timeupdate', update);
      el.removeEventListener('ended', stopped);
      el.removeEventListener('pause', stopped);
    };
  }, [loop, sections, preview, transport, stems]);

  async function importLyrics(file: File) {
    const id = ++request.current;
    if (!file.size || file.size > 512000) { setError('Choose a nonempty .lrc under 500 KB.'); return; }
    try {
      const raw = await file.text();
      if (id !== request.current) return;
      const parsed = readLyrics(raw);
      if (parsed.error || !parsed.lines.length) { setError(parsed.error || 'No timed lines found.'); return; }
      setLyrics({raw, name:file.name});
      setError('');
    } catch { if (id === request.current) setError('Could not open that LRC. Try a local copy.'); }
  }

  function playAt(seconds: number, repeat?: SongSection) {
    const el = transport.current!;
    if (!duration) return;
    if (stems) stems.setLoop(repeat, seconds);
    else el.currentTime = Math.max(0, Math.min(duration, seconds));
    setTime(el.currentTime);
    void el.play().catch(e => { if (e.name !== 'AbortError') setError('Press Play to start the recording.'); });
  }

  function seek(seconds: number) {
    setLoop(null);
    setPreview(null);
    playAt(seconds);
  }

  function switchTab(key: Feature) {
    if (busy || key === activeTab) return;
    transport.current?.pause();
    stems?.setLoop();
    setActiveTab(key);
    setChanging(false);
    setLoop(null);
    setPreview(null);
    setRate(1);
    if (player.current) player.current.playbackRate = 1;
  }

  function download(blob: Blob, suffix: string) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = (title.toLowerCase().replace(/[^\p{L}\p{N}-]+/gu, '-').slice(0, 60) || 'song') + suffix;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }

  const loaded = !!duration && !!doc.lines.length;
  const hideFiles = loadingAudio || (loaded && !changing);
  const showTools = spoken.length > 0 || (activeTab === 'structure' && sections.length > 0);
  return <section className="forge-workshop" id="forge-workshop" aria-label="Creative workshop">
    <header className="forge-workshop-head">
      {doc.lines.length > 0 && <p className="forge-eyebrow">Creative workshop</p>}
      <h2>{doc.lines.length ? title : <>Creative <em>Workshop</em></>}</h2>
    </header>
    <div role="tablist" aria-label="Song tools" className="forge-tabs">
      {tabs.map((t,i) => <button type="button" key={t.key} role="tab" aria-selected={i === tabIndex}
        tabIndex={i === tabIndex ? 0 : -1} disabled={busy} id={panelId + i} aria-controls={panelId}
        onKeyDown={e => {
          const dest = { ArrowRight:(i+1)%5, ArrowLeft:(i+4)%5, Home:0, End:4 }[e.key];
          if (dest === undefined) return;
          e.preventDefault();
          switchTab(tabs[dest].key);
          document.getElementById(panelId + dest)?.focus();
        }}
        className={i === tabIndex ? 'forge-tab-selected' : ''} onClick={() => switchTab(t.key)}>
        <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={t.icon}/></svg>
        {t.title}
      </button>)}
    </div>
    <div className="forge-desk space-y-4">
      {(!loaded || changing || !mixTab) && <p className="forge-hint">{tabs[tabIndex].hint}</p>}
      {loadingAudio && <p role="status" className="font-bold">Opening the saved recording…</p>}
      {!loadingAudio && !audio && !stems && doc.lines.length > 0 && (activeTab === 'karaoke' || activeTab === 'video') &&
        <p className="text-sm"><strong>Lyrics loaded. Add the matching audio.</strong> On iPhone, tap <b>Choose File</b> and pick your song from Files. This copy stays in your browser.</p>}
      <div hidden={hideFiles} className={(hideFiles ? 'hidden' : 'grid') + ' gap-2 ' + (!initialLrc ? 'sm:grid-cols-2' : '')}>
        {!initialLrc && <label className="forge-input">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6Zm0 0v6h6M8 12h8M8 16h6"/></svg>
          <span>{lyrics.name ? 'Change timed lyrics' : 'Choose timed lyrics'}</span>
          <span>{lyrics.name || '.lrc or timed text'}</span>
          <input className="sr-only" aria-label="Choose timed lyrics" type="file" accept=".lrc,.txt,text/plain" disabled={busy}
            onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importLyrics(f); }}/>
        </label>}
        <label className="forge-input">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 17V6l12-3v12M9 10l12-3"/><ellipse cx="6" cy="18" rx="3" ry="2.6"/><ellipse cx="18" cy="15" rx="3" ry="2.6"/></svg>
          <span>{audio ? 'Change recording' : 'Choose song audio'}</span>
          <span>{audio?.name || 'MP3, M4A, WAV or FLAC'}</span>
          <input className="sr-only" type="file" aria-label="Choose workshop recording" disabled={busy}
            accept=".mp3,.m4a,.wav,.aac,.flac,.ogg,.webm,.aif,.aiff,.caf,.mpga,audio/mpeg,audio/mp4,audio/wav,audio/flac"
            onChange={e => {
              const f = e.target.files?.[0]; e.target.value = '';
              if (!f) return;
              if (!f.size) { setError('The selected recording is empty.'); return; }
              setError('');
              setRate(1);
              onLocalAudio?.(f);
              setAudio(f);
            }}/>
        </label>
      </div>
      {(error || doc.error) && <p role="alert" className="text-sm text-blood">{error || doc.error}</p>}
      <div hidden={!mixTab || loadingAudio}>
        <StemMixer mixer={mixer} original={audio} busy={busy || !!loadingAudio} time={time} playing={playing}
          toggle={() => {
            if (!stems) return;
            if (!stems.paused) stems.pause();
            else void stems.play().catch(() => setError('Could not start the mix. Press Play to retry.'));
          }}
          scrub={at => {
            if (!stems) return;
            const range = loop === null ? null : sections[loop];
            if (range && (at < range.start || at >= range.end)) setLoop(null);
            stems.currentTime = at;
          }}/>
      </div>
      <div hidden={!audio && !stems} className="forge-transport">
        <div hidden={!!stems}>
          {audio && <div className="text-xs mb-2 break-all"><strong>{duration ? 'Ready to play' : 'Loading audio'}</strong> · {audio.name}</div>}
          <audio ref={player} controls={!busy} preload="metadata" className="w-full block" aria-label="Workshop audio"
            onLoadedMetadata={e => {
              const seconds = e.currentTarget.duration;
              if (Number.isFinite(seconds) && seconds > 0) setDuration(seconds);
              else setError('Could not read the recording length. Try a WAV or MP3.');
            }}
            onError={e => {
              if (e.currentTarget.hasAttribute('src')) {
                setDuration(0);
                setError('Could not play this recording. Choose a supported audio file.');
              }
            }}/>
        </div>
        <div className="forge-track-info">
          {loaded && <button type="button" className="forge-files"
            aria-expanded={changing} onClick={() => setChanging(!changing)} disabled={busy}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
              <path d="M3 7V5a1 1 0 0 1 1-1h5l2.5 3H20a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7ZM3 10h18"/>
            </svg>{changing ? 'Hide files' : 'Files'}
          </button>}
          <span><span className="hidden sm:inline">{clock(time)} / {clock(duration)} · </span>{spoken.length} lines · {sections.length} sections</span>
          {activeTab === 'karaoke' && <label>Speed
            <select className="bg-paper border border-ink/40 p-2 ml-2" value={rate}
              onChange={e => setRate(Number(e.target.value))}>
              {[.5,.75,.9,1,1.1,1.25].map(n => <option value={n} key={n}>{n}×</option>)}
            </select>
          </label>}
          {activeTab === 'karaoke' && !!duration && spoken.length > 0 &&
            <button type="button" className="forge-action forge-video-link" disabled={busy || mixer.loading}
              onClick={() => {
                setVideoClip(undefined);
                setKaraokeRequest(n => n + 1);
                switchTab('video');
              }}>
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
                  <rect x="2" y="5" width="14" height="14" rx="3"/><path d="M16 10l6-3v10l-6-3Z"/>
                </svg>Make karaoke video
              </button>}
        </div>
        {stems && rate !== 1 && <p className="text-xs text-mute">Changing stem speed also changes pitch. Videos render at normal speed.</p>}
        {!!duration && spoken.at(-1) && spoken.at(-1)!.seconds > duration &&
          <p className="mt-2 text-sm text-blood">Some lyrics fall after this recording ends. Check that the files match.</p>}
      </div>

      <div key={session} id={panelId} role="tabpanel" aria-labelledby={panelId + tabIndex}>
        {!showTools ? doc.lines.length > 0 && <p className="text-xs leading-relaxed text-mute">
          This file contains section markers only. Open Map to edit them.
        </p> : <>
          {activeTab === 'karaoke' && duration > 0 && <Karaoke lines={spoken} sections={sections} time={time} duration={duration}
            loop={loop} seek={seek} onLoop={i => {
              setLoop(i);
              if (i !== null) playAt(sections[i].start, sections[i]);
              else stems?.setLoop();
            }}
            download={() => download(new Blob([serializeLrc(doc)],{type:'text/plain;charset=utf-8'}),'-enhanced.lrc')}/>}
          <div hidden={activeTab !== 'video' || !duration}>
            <LyricVideoExport active={activeTab === 'video'} player={transport} stems={stems} levels={mixer.levels} loadingStems={mixer.loading}
              karaokeRequest={karaokeRequest} duration={duration} playing={playing}
              artistName={doc.metadata.find(x => /^\[ar:/i.test(x))?.slice(4,-1).trim()}
              onGuideLevel={value => mixer.setLevels(prev => withGuideLevel(prev, value))}
              lines={doc.lines} audioFile={audio} title={title} playbackTime={activeTab === 'video' ? time : 0}
              clip={videoClip} onBusyChange={rendering => { if (rendering) transport.current?.pause(); setBusy(rendering); }}/>
          </div>
          <TimingCoach lines={spoken} audioFile={audio} time={time} player={player} active={activeTab === 'timing'} seek={seek}/>
          <HookExtractor hooks={hooks} file={audio} duration={duration} active={activeTab === 'snippets'}
            previewing={!!preview} preview={range => { setPreview(range); if (range) playAt(range.start); else player.current?.pause(); }}
            openVideo={range => {
              setVideoClip(range);
              switchTab('video');
              player.current!.currentTime = range.start;
              setTime(range.start);
            }} busy={busy} onBusyChange={setBusy} download={download}/>
          {activeTab === 'structure' && <SongMap sections={sections} onChange={setEdits} lines={doc.lines}
            title={title} time={time} seek={seek} hasAudio={!!duration}/>}
        </>}
      </div>
    </div>
  </section>;
}
