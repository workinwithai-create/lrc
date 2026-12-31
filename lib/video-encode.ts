import type { ClipRange } from './video-recording';

// Encode by sample index rather than the wall clock. Audio and images keep
// identical timestamps even on a phone where painting takes several frames.
export async function encodeTimeline(
  canvas: HTMLCanvasElement, audio: AudioBuffer, range: ClipRange, mime: string,
  signal: AbortSignal, paint: (time: number) => void, progress: (value: number) => void,
): Promise<Blob | null> {
  if (!globalThis.VideoEncoder || !globalThis.AudioEncoder) return null;
  const { CanvasSource, AudioBufferSource, Mp4OutputFormat, WebMOutputFormat,
    BufferTarget, Output, canEncodeVideo, canEncodeAudio } = await import('mediabunny');
  const mp4 = mime.startsWith('video/mp4');

  const {sampleRate, numberOfChannels} = audio;
  const bitrate = 4_000_000;
  const nativeMP4 = mp4 && await canEncodeVideo('avc',{width:canvas.width,height:canvas.height,bitrate}) &&
    await canEncodeAudio('aac',{numberOfChannels,sampleRate,bitrate:192000});
  // Chromium without platform H.264/AAC encoders records MP4 as VP9 + Opus.
  // Match that capability rather than silently reverting to wall-clock timing.
  const videoCodec = nativeMP4 ? 'avc' : mp4 ? 'vp9' : 'vp8';
  const audioCodec = nativeMP4 ? 'aac' : 'opus';
  if (!await canEncodeVideo(videoCodec, {width:canvas.width, height:canvas.height, bitrate}) ||
      !await canEncodeAudio(audioCodec, {numberOfChannels, sampleRate, bitrate:192000})) return null;
  const target = new BufferTarget();
  const output = new Output({target, format: mp4 ? new Mp4OutputFormat() : new WebMOutputFormat()});
  const video = new CanvasSource(canvas, {codec:videoCodec, bitrate, keyFrameInterval:2});
  const sound = new AudioBufferSource({codec:audioCodec, bitrate:192000});
  const fps = 24;
  output.addVideoTrack(video, {frameRate:fps});
  output.addAudioTrack(sound);
  const first = Math.round(range.start * sampleRate);
  const last = Math.round(range.end * sampleRate);
  const duration = (last-first)/sampleRate;
  await output.start();
  try {
    for (let second = 0; second < duration; second++) {
      signal.throwIfAborted();
      const from = first + second * sampleRate;
      const length = Math.min(last-from, sampleRate);
      const chunk = new AudioBuffer({sampleRate, numberOfChannels, length});
      for (let c = 0; c < numberOfChannels; c++) {
        chunk.getChannelData(c).set(audio.getChannelData(c).subarray(from, from+length));
      }
      await Promise.all([sound.add(chunk), (async () => {
        for (let frame = 0; frame < fps; frame++) {
          signal.throwIfAborted();
          const at = second + frame/fps;
          if (at >= duration) break;
          paint(first/sampleRate + at);
          await video.add(at, Math.min(1/fps, duration-at));
          progress(Math.min(99, Math.floor(100*at/duration)));
        }
      })()]);
    }
    video.close();
    sound.close();
    await output.finalize();
    if (!target.buffer?.byteLength) throw new Error('No video was produced. Try another format.');
    return new Blob([target.buffer], {type:mp4 ? 'video/mp4':'video/webm'});
  } catch (error) {
    await output.cancel().catch(() => {});
    throw error;
  }
}
