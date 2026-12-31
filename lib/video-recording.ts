export type ClipRange = { start: number; end: number };

export function videoRange(duration: number, clip?: ClipRange) {
  const { start, end } = clip ?? { start: 0, end: duration };
  // Compressed recordings can differ slightly between <audio> and decodeAudioData.
  if (![duration, start, end].every(Number.isFinite) || start < 0 ||
      end > duration + 0.1 || Math.min(end, duration) - start < 0.1) {
    throw new Error('Select a range inside this recording.');
  }
  if (end - start > 600) throw new Error('Choose a hook or a recording up to ten minutes long.');
  return { start, end: Math.min(end, duration) };
}

export function recordingFormats(supports: (mime: string) => boolean) {
  // Prefer interoperable H.264 + AAC. Some engines negotiate their own MP4 codecs.
  const mp4 = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4'].find(supports);
  const webm = ['video/webm;codecs=vp8,opus', 'video/webm'].find(supports);
  return [mp4, webm].filter((mime): mime is string => !!mime);
}

type Options = {
  canvas: HTMLCanvasElement;
  audio: File;
  clip?: ClipRange;
  mime: string;
  signal: AbortSignal;
  paint: (seconds: number) => void;
  progress: (percent: number) => void;
};

/** Drive both the preview and the recording from the same audio clock. */
export async function recordLyricVideo({ canvas, audio, clip, mime, signal, paint, progress }: Options) {
  signal.throwIfAborted();
  const context = new AudioContext({sampleRate:48000});
  const tracks: MediaStreamTrack[] = [];
  let recorder: MediaRecorder | undefined;
  let source: AudioBufferSourceNode | undefined;
  let frame = 0;
  let flush = 0;
  let interrupt: (error: Error) => void;
  const stopped = new Promise<never>((_, reject) => { interrupt = reject; });
  const work = new AbortController();
  const cancel = () => { work.abort(); interrupt(new Error('Render cancelled.')); };
  const visible = () => {
    if (document.hidden) { work.abort(); interrupt(new Error('Render stopped. Keep this tab visible and try again.')); }
  };
  const timeout = () => interrupt(new Error('Recording stalled. Try a shorter clip or another format.'));
  let watchdog = window.setTimeout(timeout, 45_000);
  signal.addEventListener('abort', cancel);
  document.addEventListener('visibilitychange', visible);
  try {
    // Resume inside the button gesture, before any file or font await (mobile Safari).
    const ready = context.resume();
    const [buffer] = await Promise.race([
      Promise.all([
        audio.arrayBuffer().then(data => context.decodeAudioData(data)),
        ready,
        document.fonts.ready,
      ]),
      stopped,
    ]);
    const { start, end } = videoRange(buffer.duration, clip);
    const length = end - start;
    window.clearTimeout(watchdog);
    watchdog = window.setTimeout(timeout, (length + 15) * 1000);

    async function fixedTimeline() {
      try {
        const { encodeTimeline } = await import('./video-encode');
        return await encodeTimeline(canvas, buffer, {start, end}, mime, work.signal, paint, n => {
          window.clearTimeout(watchdog);
          watchdog = window.setTimeout(timeout, 45000);
          progress(n);
        });
      } catch (error) {
        if (work.signal.aborted) throw error;
        // Some mobile engines expose a codec but cannot initialize it.
        window.clearTimeout(watchdog);
        watchdog = window.setTimeout(timeout, (length + 15) * 1000);
        progress(0);
        return null;
      }
    }
    const encoded = await Promise.race([fixedTimeline(), stopped]);
    signal.throwIfAborted();
    const recordLive = async () => {
      const node = context.createBufferSource();
      source = node;
      node.buffer = buffer;
      const output = context.createMediaStreamDestination();
      tracks.push(...output.stream.getAudioTracks());
      node.connect(output);
      node.connect(context.destination);
      paint(start);
      // A handwritten reveal needs few frames. Keep software encoders in step with audio.
      const fps = mime.includes('avc1') ? 24 : 12;
      tracks.push(...canvas.captureStream(fps).getVideoTracks());
      if (tracks.length !== 2) throw new Error('Could not capture both picture and sound.');
      const capture = new MediaRecorder(new MediaStream(tracks), {
        mimeType: mime, videoBitsPerSecond: 4_000_000, audioBitsPerSecond: 192_000,
      });
      recorder = capture;
      const finished = new Promise<Blob>((resolve, reject) => {
        const chunks: Blob[] = [];
        let complete = false;
        capture.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
        capture.onerror = () => reject(new Error('Encoding failed. Try another video format or browser.'));
        capture.onstop = () => {
          if (!complete || !chunks.length) {
            reject(new Error('The browser stopped before the video was complete.'));
            return;
          }
          const type = (chunks[0].type || capture.mimeType || mime).split(';')[0];
          resolve(new Blob(chunks, { type }));
        };
        node.onended = () => {
          complete = true;
          // Let the final audio packet reach the muxer before stopping the recorder.
          flush = window.setTimeout(() => {
            if (capture.state !== 'inactive') capture.stop();
          }, 85);
        };
        capture.start();
        const zero = context.currentTime;
        node.start(zero, start, length);
        let previous = -1;
        function draw() {
          const elapsed = Math.min(length, context.currentTime - zero);
          try {
            if (elapsed - previous >= 1 / fps) {
              paint(start + elapsed);
              previous = elapsed;
            }
            progress(Math.min(99, Math.floor(100 * elapsed / length)));
            if (!complete) frame = requestAnimationFrame(draw);
          } catch (error) {
            reject(error);
          }
        }
        draw();
      });
      return await Promise.race([finished, stopped]);
    };
    const blob = encoded ?? await recordLive();
    // A busy software encoder can return an audio-only MP4 without an error.
    // Verify the actual container before presenting it as a finished video.
    const probe = document.createElement('video');
    const url = URL.createObjectURL(blob);
    try {
      const metadata = new Promise<void>((resolve, reject) => {
        probe.onloadedmetadata = () => resolve();
        probe.onerror = () => reject(new Error('Video could not be read. Try another format.'));
        probe.muted = probe.playsInline = true;
        probe.preload = 'metadata';
        probe.src = url;
      });
      await Promise.race([metadata, stopped]);
      if (!probe.videoWidth || !probe.videoHeight) {
        throw new Error('The browser only recorded audio. Try another format or close other tabs.');
      }
      // Some encoders produce a valid header but drop frames near the end
      // under load. Check the decoded picture timestamp, not the audio clock.
      if (Number.isFinite(probe.duration) && probe.duration + .5 < length) {
        throw new Error('Recording ended early. Try another format or close other tabs.');
      }
      if (length >= 1 && probe.requestVideoFrameCallback && probe.seekable.length &&
          probe.seekable.end(probe.seekable.length - 1) >= length - .2) {
        const lastFrame = new Promise<number>((resolve, reject) => {
          probe.onerror = () => reject(new Error('Could not check the final picture. Try another format.'));
          probe.currentTime = length - .2;
          probe.requestVideoFrameCallback((_, frame) => resolve(frame.mediaTime));
        });
        const last = await Promise.race([lastFrame, stopped]);
        if (last < length - .65) {
          throw new Error('Video frames stopped before the audio. Close other tabs or try another format.');
        }
      }
      return blob;
    } finally {
      probe.onloadedmetadata = probe.onerror = null;
      probe.removeAttribute('src');
      probe.load();
      URL.revokeObjectURL(url);
    }
  } finally {
    window.clearTimeout(watchdog);
    work.abort();
    window.clearTimeout(flush);
    signal.removeEventListener('abort', cancel);
    document.removeEventListener('visibilitychange', visible);
    cancelAnimationFrame(frame);
    if (source) {
      source.onended = null;
      source.disconnect();
    }
    if (recorder) {
      recorder.ondataavailable = recorder.onerror = recorder.onstop = null;
      if (recorder.state !== 'inactive') recorder.stop();
    }
    tracks.forEach(track => track.stop());
    void context.close();
  }
}
