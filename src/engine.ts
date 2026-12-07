import { fileURLToPath } from 'node:url';
import { type DecodeResult } from './transcript.ts';

type Reply = {type:'ready' | 'error'} | {type:'result'; result:DecodeResult};

export function createEngine(model: string) {
  let ready = false;
  let pending: {resolve: (result: DecodeResult) => void; reject: (error: Error) => void} | undefined;
  let deadline: ReturnType<typeof setTimeout>;
  const worker = Bun.spawn([process.execPath, fileURLToPath(new URL('./worker.ts', import.meta.url)), model], {
    stdout:'ignore',
    stderr:'ignore',
    serialization:'advanced',
    ipc(message: Reply) {
      if (message.type === 'ready') {
        clearTimeout(deadline);
        ready = true;
        return;
      }
      const request = pending;
      if (!request) return;
      pending = undefined;
      clearTimeout(deadline);
      if (message.type === 'result') request.resolve(message.result);
      else request.reject(new Error('Inference failed'));
    },
  });
  const exited = worker.exited.then(code => {
    ready = false;
    clearTimeout(deadline);
    pending?.reject(new Error('Recognizer stopped'));
    pending = undefined;
    return code;
  });

  function stop() {
    ready = false;
    worker.kill('SIGKILL');
    return exited;
  }

  deadline = setTimeout(stop, 60_000);

  return {
    pid: worker.pid,
    exited,
    stop,
    isReady: () => ready,
    decode(wav: Uint8Array, timeoutMs: number): Promise<DecodeResult> {
      if (!ready || pending) return Promise.reject(new Error('Recognizer unavailable'));
      return new Promise((resolve, reject) => {
        pending = {resolve, reject};
        // Stop the worker on timeout; never accept another job while it may still be decoding.
        deadline = setTimeout(stop, timeoutMs);
        try { worker.send(wav); }
        catch { void stop(); }
      });
    },
  };
}
