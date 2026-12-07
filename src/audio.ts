export const MAX_SECONDS = 120;
export const MAX_BYTES = 16000 * 2 * MAX_SECONDS + 4096;

export function validateWav(bytes: Uint8Array): void {
  const b = Buffer.from(bytes);
  if (b.length > MAX_BYTES || b.length < 44 || b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE' || b.readUInt32LE(4) !== b.length - 8) throw new Error('Invalid WAV');
  let format = false, data = false;
  for (let i = 12; i + 8 <= b.length;) {
    const size = b.readUInt32LE(i + 4), end = i + 8 + size;
    if (end > b.length) throw new Error('Truncated WAV');
    const tag = b.toString('ascii', i, i + 4);
    if (tag === 'fmt ') {
      if (format || size < 16 || b.readUInt16LE(i + 8) !== 1 || b.readUInt16LE(i + 10) !== 1 || b.readUInt32LE(i + 12) !== 16000 || b.readUInt32LE(i + 16) !== 32000 || b.readUInt16LE(i + 20) !== 2 || b.readUInt16LE(i + 22) !== 16) throw new Error('Use mono 16 kHz PCM16 WAV');
      format = true;
    }
    if (tag === 'data') {
      if (data || !format || size === 0 || size % 2 || size > 32000 * MAX_SECONDS) throw new Error('Invalid audio length');
      data = true;
    }
    i = end + (size % 2);
    if (i === b.length && format && data) return;
  }
  throw new Error('Incomplete WAV');
}
