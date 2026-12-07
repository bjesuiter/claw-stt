import { CHUNK_SECONDS, SAMPLE_RATE, validateWav } from './audio.ts';
import { type DecodeResult } from './transcript.ts';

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

function decode(wave: {sampleRate: number; samples: Float32Array}): DecodeResult {
  const stream = recognizer.createStream();
  stream.acceptWaveform(wave);
  recognizer.decode(stream);
  const {text, tokens, timestamps} = recognizer.getResult(stream);
  if (typeof text !== 'string') throw new Error('Invalid result');
  return {
    text,
    tokens: Array.isArray(tokens) ? tokens : undefined,
    timestamps: Array.isArray(timestamps) ? timestamps : undefined,
  };
}

process.on('disconnect', () => process.exit(0));
process.on('message', (wav: Uint8Array) => {
  try {
    const pcm = validateWav(wav);
    if (pcm.length > CHUNK_SECONDS * SAMPLE_RATE * 2) throw new Error('Chunk exceeds worker limit');
    const samples = new Float32Array(pcm.length / 2);
    for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2) / 32768;
    const result = decode({sampleRate:SAMPLE_RATE, samples});
    process.send!({type:'result', result});
  } catch {
    process.send!({type:'error'});
  }
});

// Check that the addon can actually decode before reporting readiness.
decode({sampleRate:SAMPLE_RATE, samples:new Float32Array(SAMPLE_RATE)});
process.send({type:'ready'});
