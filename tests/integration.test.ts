import { test, expect } from 'bun:test';
import { createEngine } from '../src/engine.ts';
import { createHandler } from '../src/server.ts';
import { SAMPLE_RATE, validateWav, writeWav } from '../src/audio.ts';

const { MODEL_DIR, TEST_WAV } = process.env;
test.skipIf(!MODEL_DIR || !TEST_WAV)('one loaded Ultra worker transcribes twice and loses readiness on exit', async () => {
  const wav = await Bun.file(TEST_WAV!).arrayBuffer();
  const engine = createEngine(MODEL_DIR!);
  try {
    const handle = createHandler(engine.decode, engine.isReady);
    const health = () => handle(new Request('http://127.0.0.1/health'));
    expect((await health()).status).toBe(503);
    for (let i = 0; i < 600 && !engine.isReady(); i++) await Bun.sleep(100);
    expect((await health()).status).toBe(200);
    for (let i = 0; i < 2; i++) {
      const response = await handle(new Request('http://127.0.0.1/transcribe', {method:'POST',headers:{'content-type':'audio/wav'},body:wav}));
      expect(response.status).toBe(200);
      const {text} = await response.json() as {text:string};
      expect(text.toLowerCase()).toContain('country');
      expect(text.toLowerCase()).toContain('ask');
      process.kill(engine.pid, 0);
    }
    await engine.stop();
    expect((await health()).status).toBe(503);
  } finally { await engine.stop(); }
}, 180_000);

test.skipIf(!MODEL_DIR || !TEST_WAV)('a generated long recording retains repeated speech across a pause', async () => {
  const clip = validateWav(await Bun.file(TEST_WAV!).bytes());
  const pcm = Buffer.alloc(SAMPLE_RATE * 124 * 2);
  const repeated = 24;
  for (let i = 0; i < repeated; i++) clip.copy(pcm, i * 5 * SAMPLE_RATE * 2);
  clip.copy(pcm, pcm.length - clip.length);
  const engine = createEngine(MODEL_DIR!);
  try {
    for (let i = 0; i < 600 && !engine.isReady(); i++) await Bun.sleep(100);
    const handle = createHandler(engine.decode, engine.isReady);
    const response = await handle(new Request('http://127.0.0.1/transcribe', {
      method:'POST', headers:{'content-type':'audio/wav'}, body:Buffer.from(writeWav(pcm)),
    }));
    expect(response.status).toBe(200);
    const {text} = await response.json() as {text:string};
    expect(text.match(/\bcountry\b/gi)?.length).toBe((repeated + 1) * 2);
  } finally { await engine.stop(); }
}, 240_000);
