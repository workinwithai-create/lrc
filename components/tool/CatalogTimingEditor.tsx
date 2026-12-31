'use client';

import { simpleLrc } from '@/lib/lrc-timing';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { AUDIO_UPLOAD_BUCKET, MAX_AUDIO_BYTES, getAudioMimeType, getSafeAudioExtension } from '@/lib/audio-storage';
import TimingEditor from './TimingEditor';

export default function CatalogTimingEditor({
  songId, title, artist, initialLrc, hasStoredAudio,
}: {
  songId: string;
  title: string;
  artist: string | null;
  initialLrc: string;
  hasStoredAudio: boolean;
}) {
  const [lrc, setLrc] = useState(initialLrc);
  const [hasAudio, setHasAudio] = useState(hasStoredAudio);
  const [localRecording, setLocalRecording] = useState<File | null>(null);
  const [working, setWorking] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(hasStoredAudio);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [recordingError, setRecordingError] = useState('');
  const audioUrl = `/api/songs/${songId}/audio`;

  function download() {
    const fileName = (title || 'song').toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.lrc';
    const url = URL.createObjectURL(new Blob([simpleLrc(lrc)], { type: 'text/plain;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function attachRecording(file: File) {
    setWorking(true);
    setRecordingError('');
    try {
      const type = getAudioMimeType(file.name, file.type);
      if (!type || !file.size || file.size > MAX_AUDIO_BYTES) throw new Error('Choose a supported recording under 25MB.');
      const tokenResponse = await fetch('/api/audio-upload-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName: file.name, contentType: type, size: file.size }),
      });
      const token = await tokenResponse.json();
      if (!tokenResponse.ok) throw new Error(token.error || 'Could not prepare audio upload');

      const { error: uploadError } = await createClient().storage.from(AUDIO_UPLOAD_BUCKET)
        .uploadToSignedUrl(token.path, token.token, file, { contentType: type });
      if (uploadError) throw new Error(uploadError.message);

      const saveResponse = await fetch(audioUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: token.path, filename: file.name }),
      });
      const saved = await saveResponse.json();
      if (!saveResponse.ok) throw new Error(saved.error || 'Could not attach recording');

      setLocalRecording(file);
      setHasAudio(true);
    } catch (error) {
      setRecordingError(error instanceof Error ? error.message : 'Could not attach recording');
    } finally {
      setWorking(false);
    }
  }

  useEffect(() => {
    if (!hasStoredAudio) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(() => {
      controller.abort();
      setRecordingError('The full download timed out. Trying streaming playback. Retry to enable exports.');
      setLoading(false);
    }, 45000);
    setLoading(true);
    setNeedsLogin(false);
    setRecordingError('');
    async function openRecording() {
      try {
        // A signed storage redirect can play in <audio> yet fail as a cross-origin
        // fetch. Retry that case same-origin for tools that need the file bytes.
        const response = await fetch(audioUrl, { cache: 'no-store', signal }).catch(reason => {
          if (signal.aborted) throw reason;
          return fetch(audioUrl + '?stream=1', {cache: 'no-store', signal});
        });
        if (response.status === 401 && !signal.aborted) {
          setNeedsLogin(true);
          setRecordingError('Sign in again to open the saved recording. Download any lyric edits first.');
          return;
        }
        if (!response.ok) throw new Error();
        const blob = await response.blob();
        if (signal.aborted) return;
        const type = blob.type.split(';')[0];
        if (!blob.size || blob.size > MAX_AUDIO_BYTES || /^(text\/|application\/json)/.test(type)) throw new Error();
        const name = (title || 'song').replace(/[^a-z0-9_-]/gi, '-') + '.' + getSafeAudioExtension('', type);
        setLocalRecording(new File([blob], name, { type }));
      } catch {
        if (!signal.aborted) setRecordingError('Trying streaming playback. Retry the full download to enable exports.');
      } finally {
        window.clearTimeout(timer);
        if (!signal.aborted) setLoading(false);
      }
    }
    void openRecording();
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [audioUrl, title, hasStoredAudio, attempt]);

  return (
    <main className="max-w-3xl mx-auto px-5 py-10 space-y-6">
      <Link href="/dashboard" className="font-mono text-xs font-bold uppercase hover:underline">← Song catalog</Link>
      <div>
        <h1 className="font-display text-4xl uppercase">{title}</h1>
        <p className="font-serif italic">{artist ?? 'Unknown artist'} · Lyric timing editor</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={download} className="bg-blood text-paper font-mono text-xs font-bold px-5 py-3">Download corrected .lrc</button>
        <button type="button" onClick={() => void navigator.clipboard.writeText(simpleLrc(lrc))} className="border-2 border-ink font-mono text-xs font-bold px-5 py-3">Copy LRC</button>
        {hasAudio && (
          <a href={`${audioUrl}?download=1`} className="border-2 border-ink font-mono text-xs font-bold px-5 py-3">Download recording</a>
        )}
      </div>
      <section className="border-2 border-ink p-4 space-y-3">
        <h2 className="font-display text-xl uppercase">Your saved song</h2>
        {hasAudio ? (
          <>
            <p role="status" className="text-sm">{loading ? 'Opening your saved recording…' :
              localRecording ? 'Audio ready. Open the Workshop below to sing along or make a lyric video.' : 'Your timed lyrics are ready.'}</p>
            {needsLogin ? <a className="forge-action inline-block" href={'/login?redirect=' + encodeURIComponent('/editor/' + songId)}>Sign in and return to this song</a>
              : !localRecording && !loading && <button type="button" className="forge-action" onClick={() => setAttempt(n => n + 1)}>Retry saved audio</button>}
          </>
        ) : (
          <>
            <p className="text-sm">Only the lyrics are saved. Attach the matching song here to keep it in your catalog. On iPhone, tap Choose File and select the audio in Files. This uses no credits.</p>
            <input type="file" accept=".mp3,.m4a,.wav,.flac,.ogg,.aac,.webm,audio/*" disabled={working}
              aria-label="Reattach your original recording"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                if (file) void attachRecording(file);
              }}
              className="block w-full font-mono text-xs" />
            {working && <p className="font-mono text-xs" role="status">Saving recording to your song…</p>}
          </>
        )}
        {recordingError && <p role="alert" className="text-sm text-blood">{recordingError}</p>}
      </section>
      <TimingEditor key={songId} initialLrc={initialLrc} audioFile={localRecording} loadingAudio={loading} savedAudioUrl={hasAudio && !loading && !needsLogin && !localRecording ? audioUrl + '?stream=1' : null} songId={songId} onLrcChange={setLrc} />
    </main>
  );
}
