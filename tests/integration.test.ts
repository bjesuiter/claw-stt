import { test, expect } from 'bun:test';
import { createEngine } from '../src/engine.ts';
import { createHandler } from '../src/server.ts';

const { MODEL_DIR, TEST_WAV } = process.env;
test.skipIf(!MODEL_DIR || !TEST_WAV)('one loaded Ultra worker transcribes twice and loses readiness on exit', async () => {
  const wav = await Bun.file(TEST_WAV!).arrayBuffer();
  const engine = createEngine(MODEL_DIR!);
  try {
    const handle = createHandler(engine.transcribe, engine.isReady);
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
