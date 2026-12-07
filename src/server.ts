import { AudioTooLong, MAX_BYTES, MAX_SECONDS, validateWav } from './audio.ts';
import { createEngine } from './engine.ts';
import { recognize, type Decode } from './recognize.ts';

export function createHandler(decode: Decode, isReady = () => true) {
  let busy = false;
  return async (req: Request): Promise<Response> => {
    const url = new URL(req.url);
    if (req.headers.has('origin')) return new Response('Browser access denied', {status:403});
    if (req.method === 'GET' && url.pathname === '/health') {
      const ready = isReady();
      return Response.json({status:ready ? 'ok' : 'unavailable', busy}, {status:ready ? 200 : 503});
    }
    if (req.method !== 'POST' || url.pathname !== '/transcribe') return new Response('Not found', {status:404});
    if (req.headers.get('content-type') !== 'audio/wav') return new Response('Use audio/wav', {status:415});
    if (!isReady()) return new Response('Recognizer unavailable', {status:503});
    if (busy) return new Response('Busy', {status:429});
    if (Number(req.headers.get('content-length')) > MAX_BYTES) return new Response('Too large', {status:413});
    busy = true;
    try {
      const reader = req.body?.getReader();
      if (!reader) return new Response('Empty body', {status:400});
      const chunks: Uint8Array[] = [];
      let size = 0;
      let timedOut = false;
      const deadline = setTimeout(() => { timedOut = true; void reader.cancel(); }, 15_000);
      try {
        while (true) {
          const {value, done} = await reader.read();
          if (done) break;
          size += value.length;
          if (size > MAX_BYTES) { await reader.cancel(); return new Response('Too large', {status:413}); }
          chunks.push(value);
        }
      } finally { clearTimeout(deadline); reader.releaseLock(); }
      if (timedOut) return new Response('Body timeout', {status:408});
      const wav = Buffer.concat(chunks);
      let pcm: Buffer;
      try { pcm = validateWav(wav); }
      catch (error) {
        if (error instanceof AudioTooLong) return new Response(error.message, {status:413});
        return new Response(`Invalid WAV (mono PCM16, 16 kHz, max ${MAX_SECONDS}s)`, {status:400});
      }
      try { return Response.json({text:await recognize(wav, pcm, decode)}); }
      catch { return new Response('Transcription failed', {status:502}); }
    } finally { busy = false; }
  };
}

if (import.meta.main) {
  const model = process.env.MODEL_DIR;
  const port = Number(process.env.PORT ?? 6066);
  if (!model || !Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Set MODEL_DIR and valid PORT');
  for (const name of ['tokens.txt','encoder.int8.onnx','decoder.int8.onnx','joiner.int8.onnx']) {
    if (!await Bun.file(`${model}/${name}`).exists()) throw new Error(`Missing model file: ${name}`);
  }
  const engine = createEngine(model);
  try {
    const server = Bun.serve({hostname:'127.0.0.1', port, maxRequestBodySize:MAX_BYTES, idleTimeout:210, fetch:createHandler(engine.decode, engine.isReady)});
    let stopping = false;
    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
      process.once(signal, () => {
        stopping = true;
        void engine.stop();
      });
    }
    console.log(`claw-stt listening on 127.0.0.1:${port}; recognizer PID ${engine.pid}`);
    const code = await engine.exited;
    if (!stopping) {
      console.error(`Recognizer exited (${code})`);
      process.exitCode = 1;
    }
    // Give the active request time to return its 502 before systemd restarts us.
    const drain = setTimeout(() => { void server.stop(true); }, 2_000);
    try { await server.stop(); }
    finally { clearTimeout(drain); }
  } finally { await engine.stop(); }
}
