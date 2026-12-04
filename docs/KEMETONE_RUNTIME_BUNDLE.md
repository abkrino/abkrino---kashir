# KemeTone offline runtime bundle

This folder is intentionally not committed with model weights or native binaries. The Windows installer build stages a locally prepared, reviewed bundle here.

## Required source bundle layout

Set ABKRINO_KEMETONE_BUNDLE_DIR to a directory containing:

```text
python/
  python.exe
  (complete portable 64-bit Python 3.11 runtime and pinned site-packages)
worker.py
model/
  config.json
  kemetone.pth
  voices/kemetone.pt
  kemetone/
    __init__.py
    ... complete KemeTone frontend and lexicons
espeak/
  libespeak-ng.dll
  espeak-ng-data/
    phontab
    ... complete matching eSpeak-NG data tree
```

The Python runtime must be self-contained and have all reviewed, pinned Windows x64 dependencies installed: PyTorch CPU, Kokoro, Misaki, Phonemizer, SoundFile, NumPy, and their transitive dependencies. The -I invocation ignores user site-packages and environment Python paths, so dependencies must be available from the portable runtime itself.

## Build from the existing development machine

The repository includes a helper that assembles a portable runtime from the previously tested local Python 3.11 environment, KemeTone snapshot, EgyptianG2P package, and eSpeak-NG DLL/data paths. Run it on the development PC where those assets already exist:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-kemetone-local.ps1
npm run dist:win
```

The helper validates the copied Python dependencies and EgyptianG2P pronunciation before staging. It does not claim that a full WAV generation, clean-machine install, resource benchmark, or license review has passed.

For a different build machine, set ABKRINO_KEMETONE_BUNDLE_DIR to a prepared bundle root and run npm run prepare:kemetone.

The preparation script validates required files and imports, then copies the bundle into resources/kemetone; electron-builder includes it under resources/kemetone beside the installed app. Do not put the model weights, DLLs, Python runtime, or generated WAVs in Git.

## Release gates

- Record exact Python/package versions and hashes in the build artifact manifest.
- Verify the exact eSpeak-NG DLL and data tree with EgyptianG2P on clean Windows x64.
- Review the license of every dependency and bundled binary. eSpeak-NG is GPL-3.0-or-later; commercial redistribution requires legal review and all applicable notices/source obligations.
- Test install and generation with networking disabled on the lowest supported customer PC.
- Measure installer size, cold start, peak working set, cashier responsiveness, timeout and cancellation.