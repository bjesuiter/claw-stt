import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateWav } from './audio.ts';

const input = process.argv[2];
if (!input) throw new Error('Usage: bun src/client.ts <audio-file>');
const endpoint = new URL(process.env.CLAW_STT_URL ?? 'http://127.0.0.1:6066');
if (endpoint.protocol !== 'http:' || endpoint.hostname !== '127.0.0.1') throw new Error('Only local loopback HTTP is allowed');
const dir = await mkdtemp(join(tmpdir(), 'claw-stt-client-'));
try {
  const wav = join(dir, 'audio.wav');
  const proc = Bun.spawn(['ffmpeg','-nostdin','-v','error','-i',input,'-t','121','-ac','1','-ar','16000','-c:a','pcm_s16le',wav], {stdout:'ignore',stderr:'ignore'});
  const timer = setTimeout(() => proc.kill('SIGKILL'), 30_000);
  try { if (await proc.exited !== 0) throw new Error('Audio conversion failed'); }
  finally { clearTimeout(timer); }
  const bytes = new Uint8Array(await Bun.file(wav).arrayBuffer());
  validateWav(bytes);
  const res = await fetch(new URL('/transcribe', endpoint), {method:'POST',headers:{'content-type':'audio/wav'},body:bytes,signal:AbortSignal.timeout(200_000)});
  if (!res.ok) throw new Error(`STT failed: HTTP ${res.status}`);
  const result = await res.json() as {text:string};
  console.log(result.text);
} finally { await rm(dir, {recursive:true, force:true}); }
