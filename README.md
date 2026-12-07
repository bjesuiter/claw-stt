# claw-stt

Small, local-only Bun speech-to-text server using **Parakeet Ultra int8** with
Sherpa ONNX. No cloud API, no uploaded weights, no OpenClaw dependency.

Created by gpt-6.1-sol

## Design and limits

Bun owns the HTTP API and CLI client. The server validates WAV input and invokes
the upstream Sherpa offline executable directly, with no shell or native network
listener. This keeps the integration small and avoids maintaining a second
WebSocket protocol. Each request loads the model: expect several seconds of
cold-start overhead. This is intentionally not a resident model worker.

- Bind is fixed to `127.0.0.1`; default port **6066**, separate from existing STT.
- `GET /health` reports liveness and busy state (not inference readiness).
- `POST /transcribe`, `Content-Type: audio/wav` → `{"text":"…"}`.
- Mono 16 kHz PCM16 WAV, at most **120 seconds**, ~3.85 MB.
- One active request, no queue; concurrent calls receive 429.
- Request body deadline 15 seconds, inference deadline 180 seconds, two CPU threads.
- No audio/transcript logging. Private temporary audio is removed in `finally`;
  abrupt termination can leave files until the OS cleans its temporary directory.
- Browser Origin requests are rejected; there is no CORS, authentication or TLS.
  Loopback is not a security boundary against local users. Never reverse-proxy
  this API to a network without adding authentication and resource isolation.
- The CLI converts formats with ffmpeg, bounds conversion time/output duration,
  rejects overlong audio rather than silently truncating it. No long-audio
  segmentation, streaming, timestamps, language selection or retry logic yet.

## Requirements

Bun 1.4.5, ffmpeg on PATH, Linux x86_64 Sherpa ONNX offline executable.
Tested with Sherpa **1.13.4** and **1.13.6** static no-TTS builds from
[upstream releases](https://github.com/k2-fsa/sherpa-onnx/releases).
Use the executable named `sherpa-onnx-offline` (not the WebSocket server).

Model: [mldecode/parakeet-ultra-onnx-int8](https://huggingface.co/mldecode/parakeet-ultra-onnx-int8),
revision `3282a6e32885b431c1543d58c7710e6e3412eac0`.
Download `tokens.txt`, `encoder.int8.onnx`, `decoder.int8.onnx`,
`joiner.int8.onnx` into a separate model directory:

```sh
MODEL_DIR="$HOME/.local/share/claw-stt/parakeet-ultra-int8"
mkdir -p "$MODEL_DIR"
for file in tokens.txt encoder.int8.onnx decoder.int8.onnx joiner.int8.onnx; do
  curl -fL --retry 3 "https://huggingface.co/mldecode/parakeet-ultra-onnx-int8/resolve/3282a6e32885b431c1543d58c7710e6e3412eac0/$file" -o "$MODEL_DIR/$file"
done
```

The conversion credits [Moondream Parakeet Ultra](https://huggingface.co/moondream/parakeet-ultra),
a post-trained [NVIDIA Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3).
Both Ultra model cards declare **CC BY 4.0**. Keep the upstream attribution and
review the model cards/license before redistributing models. Sherpa ONNX is
**Apache-2.0**; ffmpeg licensing depends on the chosen build. This repository
ships neither runtime binaries nor models and makes no accuracy guarantee.

## Run and test

```sh
bun install --frozen-lockfile
bun test
bun run check
export SHERPA_BIN=/path/to/sherpa-onnx-offline
export MODEL_DIR=/path/to/parakeet-ultra-int8
bun start
# separate terminal:
bun src/client.ts /path/to/audio.ogg
```

Optional real-speech integration test: set `TEST_WAV` to the upstream
[English smoke-test sample](https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/blob/main/test_wavs/en.wav)
(convert to mono 16 kHz PCM16 WAV if needed), along with `SHERPA_BIN` and
`MODEL_DIR`, then run `bun test`. The test checks two known words, not just HTTP
success. Audio is not stored in Git.

## Staged user service

Check out at `~/Develop/bjesuiter/claw-stt`. Create `~/.config/claw-stt/env`
(mode 600) with `SHERPA_BIN`, `MODEL_DIR` and `PORT=6066`. Copy
`deploy/claw-stt.service` to `~/.config/systemd/user/`, then reload user units.
The unit limits memory to 2 GiB and tasks to 64; verify available RAM first.
Start/enable only under your host's maintenance policy. The template assumes
Bun at `~/.bun/bin/bun`; adjust if needed.

Do **not** disable or replace existing STT until inference, service health and
client integration have been verified. This project does not modify OpenClaw,
Telegram or another STT service. For OpenClaw, a later approved cutover can use
`bun /path/to/claw-stt/src/client.ts <attachment-path>`; that is not performed
by installation. Keep old service/config intact for rollback.

## License

New code: MIT (see LICENSE). Third-party software and weights retain their
own licenses; no third-party implementation is copied here.

Agent disclosure: Submitted by Igris 🔥 (AI agent) on JB’s behalf · Initiative: JB-directed
