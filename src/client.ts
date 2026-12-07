import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AudioTooLong, MAX_BYTES, MAX_SECONDS, SAMPLE_RATE, validateWav } from './audio.ts';

const input = process.argv[2];
if (!input) throw new Error('Usage: bun src/client.ts <audio-file>');
const endpoint = new URL(process.env.CLAW_STT_URL ?? 'http://127.0.0.1:6066');
if (endpoint.protocol !== 'http:' || endpoint.hostname !== '127.0.0.1') throw new Error('Only local loopback HTTP is allowed');
const dir = await mkdtemp(join(tmpdir(), 'claw-stt-client-'));
try {
  const wav = join(dir, 'audio.wav');
  // Keep one extra sample to detect oversized input. Count samples, not source timestamps.
  const limit = MAX_SECONDS * SAMPLE_RATE + 1;
  const proc = Bun.spawn([
    'ffmpeg', '-nostdin', '-v', 'error', '-xerror', '-i', input,
    '-af', `aresample=${SAMPLE_RATE},atrim=end_sample=${limit}`,
    '-ac', '1', '-c:a', 'pcm_s16le', wav,
  ], {stdout:'ignore', stderr:'ignore'});
  const timer = setTimeout(() => proc.kill('SIGKILL'), 30_000);
  try { if (await proc.exited !== 0) throw new Error('Audio conversion failed'); }
  finally { clearTimeout(timer); }
  const converted = Bun.file(wav);
  if (converted.size > MAX_BYTES) throw new AudioTooLong();
  const bytes = await converted.bytes();
  validateWav(bytes);
  const res = await fetch(new URL('/transcribe', endpoint), {method:'POST',headers:{'content-type':'audio/wav'},body:bytes,signal:AbortSignal.timeout(200_000)});
  if (!res.ok) throw new Error(`STT failed: HTTP ${res.status}`);
  const result = await res.json() as {text:string};
  console.log(result.text);
} finally { await rm(dir, {recursive:true, force:true}); }
