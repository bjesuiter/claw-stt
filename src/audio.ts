export const SAMPLE_RATE = 16000;
export const CHUNK_SECONDS = 120;
export const MAX_SECONDS = 600;
const BYTES_PER_SECOND = SAMPLE_RATE * 2;
export const MAX_BYTES = BYTES_PER_SECOND * MAX_SECONDS + 4096;

export class AudioTooLong extends Error {
  constructor() { super(`Audio exceeds ${MAX_SECONDS} seconds`); }
}

export function validateWav(bytes: Uint8Array): Buffer {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (b.length > MAX_BYTES || b.length < 44 || b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE' || b.readUInt32LE(4) !== b.length - 8) throw new Error('Invalid WAV');
  let format = false;
  let pcm: Buffer | undefined;
  let i = 12;
  for (; i + 8 <= b.length;) {
    const size = b.readUInt32LE(i + 4), end = i + 8 + size;
    if (end > b.length) throw new Error('Truncated WAV');
    const tag = b.toString('ascii', i, i + 4);
    if (tag === 'fmt ') {
      if (format || size < 16 || b.readUInt16LE(i + 8) !== 1 || b.readUInt16LE(i + 10) !== 1 || b.readUInt32LE(i + 12) !== SAMPLE_RATE || b.readUInt32LE(i + 16) !== BYTES_PER_SECOND || b.readUInt16LE(i + 20) !== 2 || b.readUInt16LE(i + 22) !== 16) throw new Error('Use mono 16 kHz PCM16 WAV');
      format = true;
    }
    if (tag === 'data') {
      if (pcm || !format || size === 0 || size % 2) throw new Error('Invalid audio length');
      if (size > BYTES_PER_SECOND * MAX_SECONDS) throw new AudioTooLong();
      pcm = b.subarray(i + 8, end);
    }
    i = end + (size % 2);
  }
  if (i !== b.length || !pcm) throw new Error('Incomplete WAV');
  return pcm;
}

export function writeWav(pcm: Buffer): Buffer {
  const wav = Buffer.allocUnsafe(44 + pcm.length);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(SAMPLE_RATE, 24);
  wav.writeUInt32LE(BYTES_PER_SECOND, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(pcm.length, 40);
  pcm.copy(wav, 44);
  return wav;
}
