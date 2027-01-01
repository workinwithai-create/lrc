export type StemLevel = { volume: number; muted: boolean };
export type Levels = [StemLevel, StemLevel];
export type Loop = { start: number; end: number };

export function gain(level: StemLevel) {
  return level.muted ? 0 : Math.min(100, Math.max(0, level.volume)) / 100;
}

export function commonDuration(a: number, b: number) {
  // Allow a little encoder padding, never stretch a take to fit another.
  if (![a, b].every(n => Number.isFinite(n) && n > 0) || Math.abs(a - b) > .1) {
    throw new Error('Choose stems with matching lengths and the same start point.');
  }
  return Math.min(a, b);
}

export function positionAt(offset: number, elapsed: number, speed: number, duration: number, loop?: Loop) {
  const t = offset + Math.max(0, elapsed) * speed;
  return loop && t >= loop.end
    ? loop.start + (t - loop.end) % (loop.end - loop.start)
    : Math.min(t, duration);
}

export type StemMix = { buffers: [AudioBuffer, AudioBuffer]; levels: Levels };

// Both preview and video use the same channel order and linear gains.
function connectStems(context: AudioContext, mix: StemMix, output: AudioNode) {
  return mix.buffers.map((buffer, i) => {
    const source = context.createBufferSource();
    const level = context.createGain();
    level.gain.value = gain(mix.levels[i]);
    source.buffer = buffer;
    source.connect(level).connect(output);
    return { source, level };
  });
}

/** A single media clock for both stems. Each seek replaces both one-shot sources. */
export class StemPlayer extends EventTarget {
  readonly duration: number;
  readonly seeking = false;
  private context?: AudioContext;
  private tracks: ReturnType<typeof connectStems> = [];
  private offset = 0;
  private zero = 0;
  private speed = 1;
  private loop?: Loop;
  private request = 0;
  private mix: StemMix;

  constructor(mix: StemMix) {
    super();
    this.mix = mix;
    this.duration = commonDuration(mix.buffers[0].duration, mix.buffers[1].duration);
  }

  get paused() { return !this.tracks.length; }
  get ended() { return this.paused && this.offset >= this.duration; }
  get currentTime() {
    if (this.paused) return this.offset;
    return positionAt(this.offset, this.context!.currentTime - this.zero, this.speed, this.duration, this.loop);
  }
  set currentTime(seconds: number) {
    const loop = this.loop;
    this.setLoop(loop && seconds >= loop.start && seconds < loop.end ? loop : undefined, seconds);
  }
  get playbackRate() { return this.speed; }
  set playbackRate(speed: number) {
    if (speed === this.speed) return;
    this.offset = this.currentTime;
    this.speed = speed;
    if (!this.paused) this.start();
  }

  setLoop(loop?: Loop, seconds = this.currentTime) {
    this.offset = Math.max(0, Math.min(seconds, this.duration));
    this.loop = loop && loop.start < this.duration && loop.end > loop.start
      ? { start: loop.start, end: Math.min(this.duration, loop.end) } : undefined;
    if (!this.paused) this.start();
    this.dispatchEvent(new Event('seeked'));
  }

  setLevels(levels: Levels) {
    this.mix = { ...this.mix, levels };
    this.tracks.forEach(({ level }, i) => {
      level.gain.setTargetAtTime(gain(levels[i]), this.context!.currentTime, .005);
    });
  }

  connect(context: AudioContext, output: AudioNode) {
    return connectStems(context, this.mix, output);
  }

  async play() {
    const id = ++this.request;
    const context = this.context ??= new AudioContext();
    await context.resume();
    if (id !== this.request || !this.paused) return;
    if (this.ended) this.offset = 0;
    this.start();
    this.dispatchEvent(new Event('play'));
  }

  private start() {
    this.stop();
    const context = this.context!;
    this.tracks = this.connect(context, context.destination);
    const zero = this.zero = context.currentTime + .015;
    for (const { source } of this.tracks) {
      source.playbackRate.value = this.speed;
      if (this.loop) {
        source.loop = true;
        source.loopStart = this.loop.start;
        source.loopEnd = this.loop.end;
        source.start(zero, this.offset);
      } else {
        source.onended = () => {
          this.stop();
          this.offset = this.duration;
          this.dispatchEvent(new Event('ended'));
        };
        source.start(zero, this.offset, this.duration - this.offset);
      }
    }
  }

  private stop() {
    for (const { source, level } of this.tracks) {
      source.onended = null;
      source.stop();
      source.disconnect();
      level.disconnect();
    }
    this.tracks = [];
  }

  pause() {
    ++this.request;
    if (this.paused) return;
    this.offset = this.currentTime;
    this.stop();
    this.dispatchEvent(new Event('pause'));
  }

  dispose() {
    this.pause();
    void this.context?.close();
    this.context = undefined;
  }
}

// The export control edits the live vocal channel. Leave the backing untouched.
export function withGuideLevel(levels: Levels, volume: number): Levels {
  return [{ volume: Math.max(0, Math.min(100, Math.round(volume))), muted: false }, levels[1]];
}
