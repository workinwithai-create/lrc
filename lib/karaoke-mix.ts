// Use a symmetric FIR so the centre estimate is in phase with the delayed mix.
// Subtracting a phase-rotated bandpass can make the singer louder at zero.
export const centerDelay = 512;

export function centerImpulse(sampleRate: number) {
  const taps = new Float32Array(2 * centerDelay + 1);
  const upper = Math.min(9500, sampleRate * .45);
  function lowpass(hz: number, n: number) {
    return n ? Math.sin(2 * Math.PI * hz * n / sampleRate) / (Math.PI * n) : 2 * hz / sampleRate;
  }
  for (let n = -centerDelay; n <= centerDelay; n++) {
    const angle = Math.PI * n / centerDelay;
    const window = .42 + .5 * Math.cos(angle) + .08 * Math.cos(2 * angle);
    taps[centerDelay + n] = (lowpass(upper, n) - lowpass(100, n)) * window;
  }
  return taps;
}

export function connectEstimate(ctx: BaseAudioContext, input: AudioNode) {
  const dry = ctx.createGain();
  const center = ctx.createGain();
  center.gain.value = 0;
  const mono = ctx.createGain();
  mono.channelCount = 1;
  mono.channelCountMode = 'explicit';
  const taps = centerImpulse(ctx.sampleRate);
  const impulse = ctx.createBuffer(1, taps.length, ctx.sampleRate);
  impulse.getChannelData(0).set(taps);
  const bandpass = ctx.createConvolver();
  bandpass.normalize = false;
  bandpass.buffer = impulse;
  const aligned = ctx.createDelay(.1);
  aligned.delayTime.value = centerDelay / ctx.sampleRate;
  input.connect(aligned).connect(dry).connect(ctx.destination);
  input.connect(mono).connect(bandpass).connect(center).connect(ctx.destination);
  return {dry, center};
}

export function validateTrack(duration: number, actual: number) {
  if (!Number.isFinite(duration) || !Number.isFinite(actual) || duration <= 0 ||
      duration > 600 || Math.abs(actual - duration) > .10) {
    throw new Error('Use tracks with the same start and length as the song (within 0.1 s), up to 10 minutes.');
  }
}

// Use the same gain for both stems, keeping their relative levels intact even
// when several instruments would clip. Never raise the level of a quiet take.
export function stemHeadroom(voice: AudioBuffer, backing: AudioBuffer) {
  let peak = 1;
  for (let c = 0; c < 2; c++) {
    const v = voice.getChannelData(Math.min(c, voice.numberOfChannels-1));
    const b = backing.getChannelData(Math.min(c, backing.numberOfChannels-1));
    for (let i = 0; i < Math.max(v.length, b.length); i++) {
      const a = v[i] ?? 0, d = b[i] ?? 0;
      peak = Math.max(peak, Math.abs(a), Math.abs(d), Math.abs(a+d));
    }
  }
  return 1 / peak;
}
