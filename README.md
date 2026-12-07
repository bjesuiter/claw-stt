# claw-stt

Small, local-only Bun speech-to-text server using **Parakeet Ultra int8** with
Sherpa ONNX. No cloud API, no uploaded weights, no OpenClaw dependency.

Created by gpt-6.1-sol

Resident recognizer and long-audio updates implemented by Codex agents for Igris, at JB’s direction.

## Design and limits

Bun serves HTTP and starts one local worker that loads Parakeet Ultra at startup.
The worker keeps the recognizer in memory, creates a fresh stream for each
audio chunk, and exchanges audio and recognition results with the server over
IPC. It has no network listener. If the worker exits or exceeds its inference deadline, the service
exits so systemd can restart it; it does not start a worker per request.

- Bind is fixed to `127.0.0.1`; default port **6066**, separate from existing STT.
- `GET /health` returns 200 only after the worker loads the model and decodes a startup
  probe, or 503 while it is unavailable. The busy flag still reports request occupancy.
- `POST /transcribe`, `Content-Type: audio/wav` → `{"text":"…"}`.
- Mono 16 kHz PCM16 WAV, at most **10 minutes** (~19.2 MB). Recordings up to
  120 seconds go straight to the recognizer. Longer recordings use at most six
  chunks of at most 120 seconds each.
- The splitter prefers a sustained low-energy pause in the 10 seconds before
  each chunk limit. If it finds none, it repeats 1.6 seconds of audio across the
  cut. The joiner drops matching boundary words only when their timestamps
  agree inside that shared audio; it keeps uncertain matches and separate
  repetitions. Low-energy detection is not a speech classifier. The model can
  miss speech in stretches dominated by silence.
- One active request, no queue; concurrent calls receive 429.
- Request body deadline 15 seconds; total inference deadline 180 seconds per
  request; two CPU threads.
- No server-side audio files or audio/transcript logging. The CLI uses a private
  temporary directory for ffmpeg output and removes it on normal exit.
- Browser Origin requests are rejected; there is no CORS, authentication or TLS.
  Loopback is not a security boundary against local users. Never reverse-proxy
  this API to a network without adding authentication and resource isolation.
- The CLI converts formats with ffmpeg, bounds conversion time/output duration,
  rejects overlong audio rather than silently truncating it. No streaming,
  public timestamps, language selection or retry logic yet.

## Requirements

Bun 1.4.5 and ffmpeg on PATH. The lockfile pins the native
`sherpa-onnx-node` 1.13.6 addon; no standalone Sherpa executable is required.
The resident worker has been tested on Linux x86_64.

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
export MODEL_DIR=/path/to/parakeet-ultra-int8
bun start
# separate terminal:
bun src/client.ts /path/to/audio.ogg
```

Optional real-speech integration test: set `TEST_WAV` to the upstream
[English smoke-test sample](https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/blob/main/test_wavs/en.wav)
(convert to mono 16 kHz PCM16 WAV if needed), along with `MODEL_DIR`,
then run `bun test`. The test checks known words on two requests to the same
worker and that readiness drops when it stops. It also assembles a long recording
with speech on both sides of a pause and checks that all repetitions are transcribed. Audio is not stored in Git.

## Staged user service

Check out at `~/Develop/bjesuiter/claw-stt`. Create `~/.config/claw-stt/env`
(mode 600) with `MODEL_DIR` and `PORT=6066`. Run `bun install --frozen-lockfile`
before starting or upgrading the unit. Remove the obsolete `SHERPA_BIN` setting. Copy
`deploy/claw-stt.service` to `~/.config/systemd/user/`, then reload user units.
The unit limits memory to 2 GiB and tasks to 64; verify available RAM first.
Start/enable only under your host's maintenance policy. The template assumes
Bun at `~/.bun/bin/bun`; adjust if needed.

Do **not** disable or replace existing STT until inference, service health and
client integration have been verified. This project does not modify OpenClaw,
Telegram or another STT service. For OpenClaw, a later approved cutover can use
`bun /path/to/claw-stt/src/client.ts <attachment-path>`; that is not performed
by installation. Keep old service/config intact for rollback. The HTTP API is unchanged;
clients using Sherpa’s WebSocket protocol need the original service or an
explicit client migration.

## License

New code: MIT (see LICENSE). Third-party software and weights retain their
own licenses; no third-party implementation is copied here.

## Design decision: Keep pause-first chunking

Keep cutting at a quiet pause near the 120-second limit. Use 1.6 seconds of
shared audio only when no suitable pause is found. The reason is transcript
quality at the boundary, not a measured speed advantage.

A small A/B benchmark used two 124-second clips from the same [public-domain
audiobook](https://archive.org/details/alice_in_wonderland_librivox), three paired
runs per clip, and the same warmed Parakeet Ultra int8 worker. Only the pause
search was disabled in the fixed-overlap variant. Times cover processing from
PCM through transcript stitching, excluding media conversion, HTTP, and model
startup.

| Clip | Pause-first median | Always-overlap median |
| --- | ---: | ---: |
| Pause near the cut | 29.91 s | 29.89 s |
| No detected pause near the cut | 29.69 s | 29.74 s |

When a pause was found, pause-first avoided both 1.6 seconds of duplicate input
and a repeated phrase left by fixed overlap in all three runs. Without a
pause, both variants made the same cut with overlap and left the same repeated
phrase. This is a boundary-quality example, not a general speed or accuracy
benchmark.

Agent disclosure: Submitted by Igris 🔥 (AI agent) on JB’s behalf · Initiative: JB-directed
