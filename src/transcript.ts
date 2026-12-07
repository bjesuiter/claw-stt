import { SAMPLE_RATE } from './audio.ts';
import { type Segment } from './segments.ts';

export type DecodeResult = {text: string; tokens?: string[]; timestamps?: number[]};
type Word = {key: string; offset: number; time: number};

export function appendChunk(text: string, previous: Segment & DecodeResult, next: Segment & DecodeResult): string {
  let tail = next.text.trim();
  if (next.start < previous.end) {
    const from = next.start / SAMPLE_RATE;
    const until = previous.end / SAMPLE_RATE;
    const left = words(previous);
    const right = words(next);
    const leftOverlap = left.filter(word => word.time >= from && word.time < until).length;
    const rightOverlap = right.filter(word => word.time >= from && word.time < until).length;
    for (let count = Math.min(leftOverlap, rightOverlap, 32); count > 0; count--) {
      const suffix = left.slice(-count);
      if (suffix.every((word, i) => {
        const match = right[i]!;
        // A text match alone cannot distinguish a duplicate from a real repeat.
        return word.key === match.key && word.time >= from && word.time < until &&
          match.time >= from && match.time < until && Math.abs(word.time - match.time) <= 0.04;
      })) {
        tail = next.text.slice(right[count]?.offset ?? next.text.length).trim();
        break;
      }
    }
  }
  return [text, tail].filter(Boolean).join(' ');
}

function words(result: Segment & DecodeResult): Word[] {
  const {tokens, timestamps, text} = result;
  if (!tokens || !timestamps || tokens.length !== timestamps.length) return [];
  const joined = tokens.join('');
  if (joined.trim() !== text.trim()) return [];
  const out: Word[] = [];
  let token = 0;
  let tokenEnd = tokens[0]?.length ?? 0;
  const shift = joined.length - joined.trimStart().length - (text.length - text.trimStart().length);
  for (const match of text.matchAll(/\S+/gu)) {
    const key = match[0].replace(/^\p{P}+|\p{P}+$/gu, '').toLowerCase();
    if (!key || !/[\p{L}\p{N}]/u.test(key)) return [];
    const offset = match.index;
    const firstLetter = offset + match[0].search(/[\p{L}\p{N}]/u) + shift;
    while (tokenEnd <= firstLetter && token + 1 < tokens.length) tokenEnd += tokens[++token]!.length;
    const time = timestamps[token]!;
    if (!Number.isFinite(time) || time < 0 || time >= (result.end - result.start) / SAMPLE_RATE) return [];
    const absolute = result.start / SAMPLE_RATE + time;
    if (out.length && absolute <= out.at(-1)!.time) return [];
    out.push({key, offset, time:absolute});
  }
  return out;
}
