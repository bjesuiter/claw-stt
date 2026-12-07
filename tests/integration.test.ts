import { test, expect } from 'bun:test';
import { createEngine } from '../src/engine.ts';
import { createHandler } from '../src/server.ts';
import { validateWav } from '../src/audio.ts';
const { SHERPA_BIN, MODEL_DIR, TEST_WAV } = process.env;
test.skipIf(!SHERPA_BIN || !MODEL_DIR || !TEST_WAV)('real local Ultra inference through HTTP handler', async () => {
  const wav = await Bun.file(TEST_WAV!).bytes();
  validateWav(wav);
  const handle = createHandler(createEngine(SHERPA_BIN!, MODEL_DIR!));
  const response = await handle(new Request('http://127.0.0.1/transcribe', {method:'POST',headers:{'content-type':'audio/wav'},body:wav}));
  expect(response.status).toBe(200);
  const {text} = await response.json() as {text:string};
  expect(text.toLowerCase()).toContain('country');
  expect(text.toLowerCase()).toContain('ask');
}, 180_000);
