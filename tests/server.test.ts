import { test, expect } from 'bun:test';
import { createHandler } from '../src/server.ts';
import { MAX_BYTES, validateWav, writeWav } from '../src/audio.ts';
function wav(samples = 160) {
  return writeWav(Buffer.alloc(samples * 2));
}
function request(body: Uint8Array = wav(), headers: Record<string,string> = {'content-type':'audio/wav'}) {return new Request('http://127.0.0.1/transcribe', {method:'POST',headers,body:Buffer.from(body)});}
test('valid audio reaches engine, text is returned', async () => {
  const input = wav(); let received: Uint8Array | undefined;
  const handle = createHandler(async b => {received = b; return {text:'hello world'};});
  expect(await (await handle(request(input))).json()).toEqual({text:'hello world'});
  expect(received).toEqual(input);
});
test('invalid input never reaches engine', async () => {
  const handle = createHandler(async () => {throw new Error('must not run');});
  expect((await handle(request(Buffer.from('not audio')))).status).toBe(400);
  expect((await handle(request(wav(), {'content-type':'audio/ogg'}))).status).toBe(415);
  expect((await handle(request(wav(), {'content-type':'audio/wav',origin:'http://evil.test'}))).status).toBe(403);
  expect((await handle(request(new Uint8Array(MAX_BYTES + 1)))).status).toBe(413);
});
test('one request at a time; slot released after failure', async () => {
  let release!: () => void;
  const wait = new Promise<void>(r => release = r);
  const handle = createHandler(async () => {await wait; throw new Error('backend');});
  const first = handle(request());
  await Bun.sleep(5);
  expect((await handle(request())).status).toBe(429);
  release(); expect((await first).status).toBe(502);
  expect((await handle(request())).status).toBe(502);
});
test('health and unknown routes', async () => {
  const handle = createHandler(async () => ({text:''}));
  expect(await (await handle(new Request('http://127.0.0.1/health'))).json()).toEqual({status:'ok',busy:false});
  expect((await handle(new Request('http://127.0.0.1/no'))).status).toBe(404);
});
test('reject stereo, wrong rate, empty and truncated WAV', () => {
  for (const [offset, value] of [[22,2],[24,8000],[40,0],[40,99999]]) {
    const b = wav(); b.writeUInt32LE(value, offset!); expect(() => validateWav(b)).toThrow();
  }
  expect(() => validateWav(wav().subarray(0, 40))).toThrow();
  expect(() => validateWav(wav())).not.toThrow();
});
test('loading backend reports unavailable without accepting audio', async () => {
  let calls = 0;
  let ready = false;
  const handle = createHandler(async () => { calls++; return {text:'speech'}; }, () => ready);
  const health = () => handle(new Request('http://127.0.0.1/health'));
  expect((await health()).status).toBe(503);
  expect((await handle(request())).status).toBe(503);
  expect(calls).toBe(0);
  ready = true;
  expect((await health()).status).toBe(200);
  expect(await (await handle(request())).json()).toEqual({text:'speech'});
  expect(calls).toBe(1);
});
