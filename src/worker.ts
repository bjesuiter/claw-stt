import { validateWav } from './audio.ts';

const sherpa = require('sherpa-onnx-node');
const model = process.argv[2];
if (!model || !process.send) throw new Error('Start the recognizer through the HTTP server');

const recognizer = new sherpa.OfflineRecognizer({
  modelConfig: {
    transducer: {
      encoder: `${model}/encoder.int8.onnx`,
      decoder: `${model}/decoder.int8.onnx`,
      joiner: `${model}/joiner.int8.onnx`,
    },
    tokens: `${model}/tokens.txt`,
    modelType: 'nemo_transducer',
    numThreads: 2,
  },
});

function decode(wave: {sampleRate: number; samples: Float32Array}): string {
  const stream = recognizer.createStream();
  stream.acceptWaveform(wave);
  recognizer.decode(stream);
  return recognizer.getResult(stream).text;
}

process.on('disconnect', () => process.exit(0));
process.on('message', (wav: Uint8Array) => {
  try {
    const pcm = validateWav(wav);
    const samples = new Float32Array(pcm.length / 2);
    for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2) / 32768;
    const text = decode({sampleRate:16000, samples});
    if (typeof text !== 'string') throw new Error('Invalid result');
    process.send!({type:'result', text});
  } catch {
    process.send!({type:'error'});
  }
});

// Check that the addon can actually decode before reporting readiness.
decode({sampleRate:16000, samples:new Float32Array(16000)});
process.send({type:'ready'});
