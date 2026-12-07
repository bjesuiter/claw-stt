import { CHUNK_SECONDS, SAMPLE_RATE } from './audio.ts';

export type Segment = {start: number; end: number}; // Sample offsets, end exclusive.
const CHUNK = CHUNK_SECONDS * SAMPLE_RATE;
const LOOKBACK = 10 * SAMPLE_RATE;
const OVERLAP = 1.6 * SAMPLE_RATE;
const FRAME = SAMPLE_RATE / 50;
const PAUSE = SAMPLE_RATE * 0.4;

export function planSegments(pcm: Buffer): Segment[] {
  const samples = pcm.length / 2;
  const segments: Segment[] = [];
  let start = 0;
  while (samples - start > CHUNK) {
    const cap = start + CHUNK;
    const pause = lastPause(pcm, cap - LOOKBACK, cap);
    const end = pause ?? cap;
    segments.push({start, end});
    start = pause ?? cap - OVERLAP;
  }
  segments.push({start, end:samples});
  return segments;
}

function lastPause(pcm: Buffer, start: number, end: number): number | undefined {
  let quietStart = start;
  let cut: number | undefined;
  for (let frame = start; frame < end; frame += FRAME) {
    let squares = 0;
    for (let i = frame; i < frame + FRAME; i++) {
      const sample = pcm.readInt16LE(i * 2);
      squares += sample * sample;
    }
    // Require sustained low energy (about -45 dBFS), not a single quiet frame.
    if (squares <= FRAME * 184 ** 2) {
      if (frame + FRAME - quietStart >= PAUSE) cut = Math.floor((quietStart + frame + FRAME) / 2);
    } else {
      quietStart = frame + FRAME;
    }
  }
  return cut;
}
