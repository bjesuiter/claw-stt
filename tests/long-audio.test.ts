import { expect, test } from 'bun:test';
import { MAX_SECONDS, SAMPLE_RATE, validateWav, writeWav } from '../src/audio.ts';
import { createHandler } from '../src/server.ts';
import { appendChunk } from '../src/transcript.ts';

const sample = (seconds: number) => Math.round(seconds * SAMPLE_RATE);

function recording(seconds: number, pauses: Array<[number, number]> = []) {
  const pcm = Buffer.alloc(sample(seconds) * 2);
  // A non-quiet waveform with an identifiable position in every sample.
  for (let i = 0; i < pcm.length / 2; i++) pcm.writeInt16LE((i % 997 + 1000) * (i % 2 ? 1 : -1), i * 2);
  for (const [from, to] of pauses) pcm.fill(0, sample(from) * 2, sample(to) * 2);
  return pcm;
}

function request(wav: Buffer) {
  return new Request('http://127.0.0.1/transcribe', {
    method:'POST', headers:{'content-type':'audio/wav'}, body:Buffer.from(wav),
  });
}

test('a late sustained pause splits at its midpoint without overlapping or dropping samples', async () => {
  const pcm = recording(125, [[111,112], [117,118], [119,119.1]]);
  const inputs: Buffer[] = [];
  const handle = createHandler(async wav => {
    inputs.push(validateWav(wav));
    return {text:'Again.'};
  });
  const result = await handle(request(writeWav(pcm)));
  expect(await result.json()).toEqual({text:'Again. Again.'});
  expect(inputs.map(p => p.length / 2)).toEqual([sample(117.5), sample(7.5)]);
  expect(Buffer.concat(inputs).equals(pcm)).toBe(true);
});

test('continuous audio uses hard-capped chunks and exact overlap, including the final sample', async () => {
  const pcm = recording(123);
  const inputs: Buffer[] = [];
  const handle = createHandler(async wav => {
    inputs.push(validateWav(wav));
    return inputs.length === 1
      ? {text:'Say it again.', tokens:['Say', ' it', ' again', '.'], timestamps:[117, 118, 119.20, 119.28]}
      : {text:'Again, again, please.', tokens:['Again', ',', ' again', ',', ' please', '.'], timestamps:[0.80, 0.88, 1.12, 1.20, 1.68, 1.76]};
  });
  const result = await handle(request(writeWav(pcm)));
  expect(await result.json()).toEqual({text:'Say it again. again, please.'});
  expect(inputs.map(p => p.length / 2)).toEqual([sample(120), sample(4.6)]);
  expect(inputs[0]!.equals(pcm.subarray(0, sample(120) * 2))).toBe(true);
  expect(inputs[1]!.equals(pcm.subarray(sample(118.4) * 2))).toBe(true);
});

test('an identical phrase at a different time, or with missing timing, is retained', () => {
  const previous = {
    start:0, end:sample(120), text:'Red light.', tokens:['Red',' light','.'], timestamps:[118.56, 118.64, 118.72],
  };
  const next = {
    start:sample(118.4), end:sample(124), text:'Red light.', tokens:['Red',' light','.'], timestamps:[1.20, 1.36, 1.44],
  };
  expect(appendChunk(previous.text, previous, next)).toBe('Red light. Red light.');
  expect(appendChunk(previous.text, previous, {...next, timestamps:undefined})).toBe('Red light. Red light.');
});

test('rejects one sample over the duration limit without inference', async () => {
  let called = false;
  const handle = createHandler(async () => { called = true; return {text:'unexpected'}; });
  const response = await handle(request(writeWav(Buffer.alloc((sample(MAX_SECONDS) + 1) * 2))));
  expect(response.status).toBe(413);
  expect(called).toBe(false);
});

test('a failure in a later chunk fails the request, not a partial transcript', async () => {
  let calls = 0;
  const budgets: number[] = [];
  const handle = createHandler(async (_wav, budget) => {
    budgets.push(budget);
    if (++calls === 1) {
      await Bun.sleep(20);
      return {text:'incomplete'};
    }
    throw new Error('inference failed');
  });
  const data = writeWav(Buffer.alloc(sample(121) * 2));
  expect((await handle(request(data))).status).toBe(502);
  expect(calls).toBe(2);
  expect(budgets[1]!).toBeLessThan(budgets[0]! - 10);
});

test('accepts the full 10 minutes with at most six decodes', async () => {
  const pcm = recording(MAX_SECONDS);
  const lengths: number[] = [];
  const handle = createHandler(async wav => {
    lengths.push(validateWav(wav).length / 2);
    return {text:'speech'};
  });
  const result = await handle(request(writeWav(pcm)));
  expect(result.status).toBe(200);
  expect(lengths).toEqual([120, 120, 120, 120, 120, 8].map(sample));
});
