import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function createEngine(bin: string, model: string) {
  return async (wav: Uint8Array): Promise<string> => {
    const dir = await mkdtemp(join(tmpdir(), 'claw-stt-'));
    try {
      const file = join(dir, 'input.wav');
      await Bun.write(file, wav);
      const proc = Bun.spawn([bin, `--tokens=${model}/tokens.txt`, `--encoder=${model}/encoder.int8.onnx`, `--decoder=${model}/decoder.int8.onnx`, `--joiner=${model}/joiner.int8.onnx`, '--model-type=nemo_transducer', '--num-threads=2', '--print-args=false', file], {stdout:'pipe', stderr:'ignore'});
      const timer = setTimeout(() => proc.kill('SIGKILL'), 180_000);
      try {
        const reader = proc.stdout.getReader();
        const chunks: Uint8Array[] = [];
        let size = 0;
        try {
          while (true) {
            const {done, value} = await reader.read();
            if (done) break;
            size += value.length;
            if (size > 1_000_000) { proc.kill('SIGKILL'); throw new Error('Output too large'); }
            chunks.push(value);
          }
        } finally { reader.releaseLock(); }
        const output = Buffer.concat(chunks).toString();
        if (await proc.exited !== 0 || output.length > 1_000_000) throw new Error('Inference failed');
        const result = JSON.parse(output.trim());
        if (typeof result.text !== 'string') throw new Error('Invalid inference result');
        return result.text;
      } finally { clearTimeout(timer); proc.kill(); await proc.exited; }
    } finally { await rm(dir, {recursive:true, force:true}); }
  };
}
