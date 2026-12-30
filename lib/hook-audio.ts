export type Clip = { start: number; end: number };

export function clipInBounds({start, end}: Clip, duration: number) {
  return [start, end, duration].every(Number.isFinite) && start >= 0 &&
    end <= duration + 1e-6 && end - start >= 15 - 1e-6 && end - start <= 30 + 1e-6;
}

/** Interleave an exact selection, preserving stereo and rejecting truncated sources. */
export function wavClip(buffer: Pick<AudioBuffer, 'length'|'sampleRate'|'numberOfChannels'|'getChannelData'>, range: Clip): Blob {
  const rate = buffer.sampleRate;
  const start = Math.round(range.start * rate);
  const count = Math.round((range.end - range.start) * rate);
  if (!clipInBounds(range, buffer.length / rate) || start + count > buffer.length)
    throw new Error('This clip extends past the decoded audio. Move the start earlier.');
  const channels = Math.min(2, buffer.numberOfChannels);
  const bytes = new ArrayBuffer(44 + count * channels * 2);
  const view = new DataView(bytes);
  function label(at: number, value: string) {
    for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i));
  }
  label(0,'RIFF'); view.setUint32(4, bytes.byteLength - 8, true);
  label(8,'WAVEfmt '); view.setUint32(16,16,true); view.setUint16(20,1,true);
  view.setUint16(22,channels,true); view.setUint32(24,rate,true);
  view.setUint32(28,rate * channels * 2,true); view.setUint16(32,channels * 2,true);
  view.setUint16(34,16,true); label(36,'data'); view.setUint32(40,bytes.byteLength - 44,true);
  const tracks = Array.from({length: channels}, (_, i) => buffer.getChannelData(i));
  let pos = 44;
  for (let i = start; i < start + count; i++) {
    for (const track of tracks) {
      const value = Math.max(-1, Math.min(1, track[i]));
      view.setInt16(pos, Math.round(value * (value < 0 ? 32768 : 32767)), true);
      pos += 2;
    }
  }
  return new Blob([bytes], { type: 'audio/wav' });
}
