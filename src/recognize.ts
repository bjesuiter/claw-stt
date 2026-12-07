import { writeWav } from './audio.ts';
import { planSegments, type Segment } from './segments.ts';
import { appendChunk, type DecodeResult } from './transcript.ts';

const INFERENCE_MS = 180_000;
export type Decode = (wav: Uint8Array, timeoutMs: number) => Promise<DecodeResult>;

export async function recognize(wav: Buffer, pcm: Buffer, decode: Decode): Promise<string> {
  const deadline = performance.now() + INFERENCE_MS;
  const segments = planSegments(pcm);
  let text = '';
  let previous: (Segment & DecodeResult) | undefined;
  for (const segment of segments) {
    const input = segments.length === 1 ? wav : writeWav(pcm.subarray(segment.start * 2, segment.end * 2));
    const remaining = Math.ceil(deadline - performance.now());
    if (remaining <= 0) throw new Error('Inference deadline exceeded');
    const result = await decode(input, remaining);
    if (segments.length === 1) return result.text;
    const current = {...segment, ...result};
    text = previous ? appendChunk(text, previous, current) : result.text.trim();
    previous = current;
  }
  return text;
}
