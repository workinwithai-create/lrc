/** All timestamps are in song seconds. Positive latency means the recording is late. */
export type BeatGrid = { bpm: number; firstBeat: number; divisions: 1 | 2 | 4 };
export type Entry = {
  target: number;
  actual: number | null;
  deltaMs: number | null;
  review: boolean;
};

export function cueTarget(cue: number, grid?: BeatGrid) {
  if (!grid) return cue;
  const step = 60 / grid.bpm / grid.divisions;
  const index = Math.max(Math.ceil(-grid.firstBeat / step), Math.round((cue - grid.firstBeat) / step));
  return Math.max(0, grid.firstBeat + index * step);
}

/**
 * Find sustained rises from relative quiet in an isolated vocal stem. Use the
 * loudest channel per 10 ms frame so out-of-phase stereo doesn't cancel.
 * Retain only times, not the decoded audio, for repeated grid / delay edits.
 */
export function vocalOnsets(channels: Float32Array[], rate: number): number[] {
  if (!channels.length || !channels[0].length || !Number.isFinite(rate) || rate < 100) return [];
  const size = Math.round(rate / 100);
  const rms = new Float32Array(Math.floor(channels[0].length / size));
  for (const samples of channels) {
    for (let i = 0; i < rms.length; i++) {
      let power = 0;
      for (let j = i * size; j < (i + 1) * size; j++) power += samples[j] ** 2;
      rms[i] = Math.max(rms[i], Math.sqrt(power / size));
    }
  }
  if (rms.length < 8) return [];
  const levels = rms.slice().sort();
  const peak = levels[Math.floor(levels.length * .98)];
  const noise = levels[Math.floor(levels.length * .10)];
  // Ignore low-level bleed and single clicks. A loud, continuous bed of
  // sound without quiet breaks is not a useful vocal reference.
  const gate = Math.max(.0005, peak * .035, noise * 2.5);
  const times: number[] = [];
  let quiet = 6;
  for (let i = 0; i <= rms.length - 8; i++) {
    if (rms[i] < gate) {
      quiet++;
      continue;
    }
    if (quiet >= 5) {
      let sustained = 0;
      for (let j = i; j < i + 8; j++) if (rms[j] >= gate) sustained++;
      if (sustained >= 6) times.push(i * size / rate);
    }
    quiet = 0;
  }
  return times;
}

export function measureEntry(target: number, actual: number | null, delayMs: number, review = false): Entry {
  const deltaMs = actual === null ? null : Math.round((actual - target) * 1000 - delayMs) || 0;
  return { target, actual, deltaMs, review };
}

/**
 * Both lists are sorted. Assign each attack only to its closest cue, within
 * 600 ms. If multiple plausible attacks compete, flag the pick for review.
 */
export function matchEntries(targets: number[], onsets: number[], delayMs: number): Entry[] {
  let pos = 0;
  return targets.map((target, i) => {
    const center = target + delayMs / 1000;
    const next = targets[i + 1];
    const end = Math.min(center + .6, next === undefined ? Infinity : center + (next - target) / 2);
    while (pos < onsets.length && onsets[pos] < center - .6) pos++;
    let best: number | null = null;
    let distance = Infinity, second = Infinity;
    while (pos < onsets.length && onsets[pos] <= end) {
      const onset = onsets[pos++];
      const gap = Math.abs(onset - center);
      if (gap < distance) {
        second = distance;
        distance = gap;
        best = onset;
      } else second = Math.min(second, gap);
    }
    // Two cues can snap to the same beat, or straddle an onset by equally
    // small amounts. Avoid treating either assignment as a confident match.
    const ambiguousCue = best !== null && [targets[i - 1], next].some(cue =>
      cue !== undefined && Math.abs(best! - delayMs / 1000 - cue) - distance < .1
    );
    return measureEntry(target, best, delayMs, best !== null && (ambiguousCue || distance > .35 || second - distance < .1));
  });
}
