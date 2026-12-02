# KemeTone — isolated offline TTS evaluation

**Status:** research/benchmark only — not integrated into ABKRINO POS.  
**Target:** one female Egyptian Arabic voice for V1. Male voice is deferred.  
**Working branch:** `v2/review-and-stabilization`

## 1. Why this candidate

The model card for [Rabe3/KemeTone](https://huggingface.co/Rabe3/kemetone) describes an Egyptian Cairene female voice, 81.8M parameters, 24 kHz mono output, CPU/CUDA support, Apache-2.0 licensing, and a 327 MB FP32 model weight.

The model card's CPU claim is a compatibility statement, **not proof that it is fast or light enough for customer PCs**. The weight file is only one part of the shipped footprint.

## 2. Known technical requirements and limitations

- The documented inference path uses PyTorch, Kokoro `KModel`, the model's own `EgyptianG2P` frontend, the voice embedding, and `soundfile`.
- The phonemizer requires espeak-ng (or a supported espeak-ng library path).
- The model-specific EgyptianG2P frontend and exception lexicons must be used; replacing them with a generic Arabic phonemizer can degrade pronunciation.
- Diacritics materially improve pronunciation. Plain unvowelled Arabic may be accepted but can drift toward Modern Standard Arabic vowels.
- The published voice is Cairene, **not Alexandrian**. Evaluate whether the accent is acceptable for the intended Egyptian retail announcements before approval.
- Digits, Latin text, and English code-switching are not directly handled. Normalize prices, quantities, percentages, and currency into Arabic words before inference; define explicit handling for English product names.
- Long text must be split at sentence boundaries; the documented context limit is 510 tokens.
- The model card says the voice is modeled on a real person. Do not imitate or imply endorsement by that person. Provide appropriate synthetic-voice disclosure where listeners could otherwise assume a genuine human recording.

## 3. Isolation rule

Do not import PyTorch, Kokoro, espeak-ng, or model files into the Electron application during this experiment. Do not change the production announcer path yet. The benchmark must run independently so that failure, crashes, memory use, or dependency conflicts cannot affect cashier operations.

Do not commit model weights, generated audio containing customer data, Hugging Face tokens, or downloaded runtime binaries to Git.

## 4. Required benchmark dataset

Use the same fixed prompts on every machine, with no customer names or sensitive data:

1. Short offer (5–8 seconds): `النهارده عندنا عرض مميز، تعالى واستفيد قبل ما الكمية تخلص.`
2. Price and quantity: `اتنين بسكوت بخمستاشر جنيه، وتلاتة شيبسي بعشرين جنيه.`
3. Percentage: `خصم خمسة وعشرين في المية على منتجات مختارة.`
4. Product names: include common Egyptian grocery names and difficult brand/product pronunciations.
5. Mixed text: include a controlled English product name and confirm the normalizer's expected output before synthesis.
6. Long offer: 15–20 seconds, with punctuation and multiple sentence boundaries.

Keep a human-reviewed expected spoken form for each prompt. Do not silently alter the meaning of prices, quantities, discounts, or product names during normalization.

## 5. Measurements to record

| Metric | Required evidence |
|---|---|
| Clean install footprint | Total installed bytes for Python/runtime, model, frontend, espeak-ng, and support files |
| Cold start | Time from worker launch to first generated WAV |
| Warm generation | Elapsed time for each fixed prompt after model load |
| Real-time factor | Generation seconds divided by resulting audio duration |
| Peak RAM | Worker peak working set; also record idle and post-unload memory |
| CPU | Average and peak utilization; thread count; test with CPU thread cap |
| POS impact | Search, barcode entry, add-to-cart, and checkout responsiveness while worker runs |
| Cancellation | Time from cancel request until worker exits and temporary output is cleaned |
| Offline proof | Successful generation with network disconnected and no runtime downloads |
| Audio validity | WAV header, 24 kHz mono, non-empty duration, playback, and no truncated output |

Record machine CPU model, RAM, Windows version/build, storage type, and whether GPU was disabled. Do not compare results without recording the hardware.

## 6. Initial test sequence

1. Create a disposable Windows x64 virtual environment outside the POS project.
2. Inspect and pin the exact upstream `requirements.txt` and transitive dependencies before installation. Record package versions and download sizes; do not guess or use unpinned latest dependencies.
3. Install the required espeak-ng runtime in the isolated test environment.
4. Download the model, config, voice embedding, and EgyptianG2P frontend once; record each file's size and SHA-256.
5. Run the official minimal inference example on CPU only, with a bounded thread count. First verify a short prompt, then run the full fixed prompt set.
6. Measure cold and warm performance, peak RAM, CPU, real-time factor, and cancellation behavior.
7. Keep the POS open and repeat search, barcode, cart, and checkout actions while synthesis runs. Record visible lag or missed input.
8. Disconnect all network interfaces, restart the isolated runner, and repeat generation to prove no runtime network dependency.
9. Repeat on the lowest supported customer hardware before making any packaging decision.

## 7. Architecture only if the benchmark passes

```text
ABKRINO POS UI
    | asynchronous local IPC
    v
Dedicated Speech Worker (separate process)
    | bounded CPU threads / low priority / cancellation
    v
KemeTone + EgyptianG2P
    |
    v
Temporary WAV -> Preview -> Save
    |
    v
Existing local announcements folder + playlist
```

- Never run inference in the Electron renderer, React event handler, or Electron main process.
- Do not load the model at application startup. Load on demand; unload after an agreed idle timeout.
- Enforce one generation at a time, a hard timeout, cancellation, bounded logs, and cleanup of partial files.
- Preview must happen before saving to the playlist. Playback must use the generated WAV and must never invoke the model.
- All model/runtime assets must be included in the offline installer (or an owner-approved offline installation package). The customer must not need to install Python or another application separately.
- If the full runtime is too large or too slow, evaluate a proven smaller deployment path only after confirming numerical/audio quality. ONNX conversion is not assumed to be straightforward or supported.

## 8. Decision gates

**Reject or defer KemeTone** if any of the following occurs:
- Egyptian pronunciation or the Cairene accent is unacceptable for the target customers.
- Dependency footprint is not acceptable for the installer/storage constraints.
- Low-end CPU generation causes unacceptable cashier lag or sustained resource saturation.
- Offline clean-machine installation requires manual developer setup or downloads.
- Cancellation, timeout, corrupt-model handling, or restart recovery is unreliable.
- Commercial redistribution rights for every bundled component cannot be confirmed.

**Approve for integration only after** a measured benchmark report exists, the complete dependency/license inventory is reviewed, and the owner reviews sample audio. After that, implement the worker and preview/save flow behind a capability check, then run the full Windows offline acceptance test.

## 9. Current state

- Candidate selected for evaluation: KemeTone, one female voice.
- Isolated benchmark code: not yet implemented.
- Model/runtime downloaded and tested: no.
- CPU/RAM/installer measurements: none.
- Production integration: none.
- Windows offline acceptance: not run.
- Existing System.Speech implementation remains in place and still requires an installed Arabic Windows voice.

**Do not mark the announcer complete based on this document or on CI success alone.**


## Benchmark harness added — 2026-12-02

- Standalone runner: \`tools/kemetone-benchmark/benchmark.py\`.
- Starter retail prompts: \`tools/kemetone-benchmark/prompts.example.json\`.
- Run instructions and measurement definitions: \`tools/kemetone-benchmark/README.md\`.
- The runner uses a local model directory, CPU-only inference, bounded PyTorch threads, and Hugging Face offline mode. It records model initialization, first-WAV latency, per-prompt RTF, process CPU time, Windows peak working set, and local asset footprint.
- It does not yet measure cashier responsiveness, cancellation, or clean-machine installation. No model weights or runtime dependencies have been added to the POS.
- The upstream dependency file must still be retrieved, reviewed, and pinned before installing the isolated environment. No benchmark has been run yet.


## Dependency review update — 2026-12-02

The user supplied the upstream requirements file contents:
- kokoro>=0.9.4
- torch>=2.1
- soundfile
- numpy

A verbatim reference copy is stored at \`tools/kemetone-benchmark/requirements.upstream.txt\`. These are minimum versions only, not a lockfile. A Windows/Python 3.11 compatible, fully pinned dependency set is still required before environment installation.

### Critical Windows phonemiser gate

KemeTone requires eSpeak-NG for its Egyptian G2P frontend. The standard phonemizer documentation warns about Windows installation issues; its own Arabic backend test is skipped on Windows because Arabic is not supported by the standard Windows MSI build. This is a risk to investigate, not proof that KemeTone's custom EgyptianG2P cannot work. The exact EgyptianG2P path must be tested with the intended local eSpeak-NG DLL and data package on a clean Windows machine. No model/runtime assets have been added to the POS installer.


## Windows DLL candidate research — 2026-12-02

The `espeakng-loader` 0.2.4 project publishes Windows x64 and ARM64 wheels and exposes `get_library_path()` plus `get_data_path()`. Its documented Phonemizer integration sets both the native library and data directory. This is a promising isolated test candidate, not a verified KemeTone integration.

**Unresolved compatibility point:** KemeTone's model card documents `KEMETONE_ESPEAK_LIB` using a Unix `.so` example. The actual `EgyptianG2P` implementation has not yet been inspected. We must verify whether it accepts a Windows DLL path and how it locates eSpeak-NG data. Do not infer this from the loader's existence.

**Licensing gate:** the loader package is MIT, while the eSpeak-NG native library is GPL-3.0-or-later. If distributed inside the commercial POS installer, the complete license obligations and source/notices must be reviewed before release.

No DLL, eSpeak-NG data, loader package, or model assets have been added to the POS. No Windows G2P test has been run.


## G2P-only smoke test added — 2026-12-02

A separate `tools/kemetone-benchmark/g2p_smoke_test.py` now checks the custom `EgyptianG2P` frontend without loading PyTorch model weights. It accepts explicit paths to the local KemeTone package, eSpeak-NG DLL, and matching data directory; configures the Phonemizer wrapper before importing KemeTone; and records phonemes plus elapsed time in a JSON report.

The test script has not been executed against the upstream KemeTone package or on Windows yet. A passing result would validate only G2P initialization/conversion, not full TTS, offline installer behavior, or commercial license compliance.
