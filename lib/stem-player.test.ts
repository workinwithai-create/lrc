import assert from 'node:assert/strict';
import { it } from 'node:test';
import { withGuideLevel, commonDuration, gain, positionAt, StemPlayer } from './stem-player.ts';

it('accepts encoder padding without stretching either stem', () => {
  assert.equal(commonDuration(40.05, 40), 40);
  for (const bad of [0, 38, Infinity, NaN]) assert.throws(() => commonDuration(40, bad));
});

it('wraps lyric time at the same boundaries even after skipped animation frames', () => {
  const section = { start: 5, end: 10 };
  assert.equal(positionAt(8, -.015, 1, 20), 8);
  assert.equal(positionAt(8, 4, .5, 20, section), 5);
  assert.equal(positionAt(8, 10, 1.25, 20, section), 5.5);
  assert.equal(positionAt(8, 15, 1, 20), 20);
});

it('mutes independently without discarding the level', () => {
  const level = { muted: false, volume: 35 };
  assert.equal(gain({ ...level, muted: true }), 0);
  assert.equal(gain(level), .35);
  assert.equal(gain({ muted: false, volume: 0 }), 0);
});

class TestContext {
  currentTime = 1;
  destination = {};
  starts: number[][] = [];
  stops = 0;
  levels: number[] = [];
  async resume() {}
  async close() {}
  createGain() {
    const index = this.levels.length;
    const levels = this.levels;
    return {
      gain: {
        set value(v: number) { levels[index] = v; },
        setTargetAtTime(v: number) { levels[index] = v; },
      },
      connect() {}, disconnect() {},
    };
  }
  createBufferSource() {
    const context = this;
    return {
      playbackRate: { value: 1 }, loop: false, loopStart: 0, loopEnd: 0,
      connect: (node: unknown) => node, disconnect() {},
      start(...args: number[]) {
        context.starts.push([...args, this.playbackRate.value, this.loopStart, this.loopEnd]);
      },
      stop() { context.stops++; },
    };
  }
}

it('schedules both tracks together and uses the same mix for video', async t => {
  const context = new TestContext();
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');
  Object.defineProperty(globalThis, 'AudioContext', {
    configurable: true, value: class { constructor() { return context; } },
  });
  t.after(() => {
    if (saved) Object.defineProperty(globalThis, 'AudioContext', saved);
    else Reflect.deleteProperty(globalThis, 'AudioContext');
  });
  const buffer = { duration: 40 } as AudioBuffer;
  const player = new StemPlayer({
    buffers: [buffer, buffer],
    levels: [{ volume: 100, muted: false }, { volume: 70, muted: false }],
  });
  const pending = player.play();
  player.pause();
  await pending;
  assert.equal(context.starts.length, 0);
  await player.play();
  assert.deepEqual(context.levels, [1, .7]);
  player.setLevels([{ volume: 90, muted: true }, { volume: 55, muted: false }]);
  assert.deepEqual(context.levels, [0, .55]);
  assert.equal(context.starts.length, 2);
  player.currentTime = 20;
  player.playbackRate = .75;
  player.setLoop({ start: 5, end: 10 }, 5);
  context.currentTime = 9.015;
  assert.ok(Math.abs(player.currentTime - 6) < 1e-6);
  player.currentTime = 22;
  assert.equal(context.starts.length, 10);
  for (let i = 0; i < context.starts.length; i += 2) {
    assert.deepEqual(context.starts[i], context.starts[i+1]);
  }
  assert.deepEqual(context.starts[6].slice(1), [5, .75, 5, 10]);
  assert.deepEqual(context.starts[8].slice(1), [22, 18, .75, 0, 0]);
  player.pause();
  context.currentTime += 10;
  assert.equal(player.currentTime, 22);
  assert.equal(context.stops, 10);
  const video = new TestContext();
  player.connect(video as unknown as AudioContext, {} as AudioNode);
  assert.deepEqual(video.levels, [0, .55]);
  player.dispose();
});

it('uses exact guide levels, including zero, and leaves backing volume and mute alone', () => {
  const levels = [{ volume: 65, muted: true }, { volume: 87, muted: true }] as const;
  for (const amount of [0, 15, 27, 30, 50, 100]) {
    const next = withGuideLevel([...levels], amount);
    assert.equal(gain(next[0]), amount / 100);
    assert.equal(next[1], levels[1]);
    assert.equal(gain(next[1]), 0);
  }
  assert.equal(levels[0].muted, true);
});
