# KemeTone isolated benchmark runner

This experiment is not imported by Electron and adds no dependencies or model files to the POS installer.

## Scope and safety
- Run in a disposable Python virtual environment outside the POS runtime.
- The local model folder must contain config.json, kemetone.pth, voices/kemetone.pt, and the model's kemetone/ Python package.
- Review and pin the model repository's exact requirements.txt and all transitive dependencies before installing. This harness intentionally does not guess package versions or install dependencies.
- Provide espeak-ng in the isolated environment. For a shared-library install, set KEMETONE_ESPEAK_LIB to its library path.
- Use no customer data. Review prompt wording and pronunciation before acceptance testing.

## PowerShell run
    py -3.11 -m venv .venv-kemetone
    .\.venv-kemetone\Scripts\Activate.ps1
    # Install only reviewed and pinned upstream dependencies here.
    $env:HF_HUB_OFFLINE = "1"
    python tools\kemetone-benchmark\benchmark.py --model-dir "D:\AI\KemeTone" --prompts "tools\kemetone-benchmark\prompts.example.json" --threads 4 --output-dir "D:\AI\KemeTone\benchmark-audio" --report "D:\AI\KemeTone\benchmark-report.json"

The model files must already be downloaded locally. HF_HUB_OFFLINE=1 prevents Hugging Face Hub downloads during execution.

## Measurements
- Model + G2P initialization time and process-start-to-first-WAV time.
- Per-prompt generation time and real-time factor (RTF).
- Process CPU time relative to wall time.
- Peak process working set on Windows.
- Local model/G2P asset footprint and WAV sizes.

The script uses CPU only, even if CUDA is installed. The --threads option caps PyTorch intra-op threads; run separate trials with 2, 4, and 6 threads.

## Not measured
Cashier interaction latency, cancellation response, clean offline installation, system-wide CPU sampling, and customer-machine behavior require separate tests. Do not infer these from this report.

The included prompts are smoke-test text, not a linguistically reviewed normalization set. Correct Egyptian diacritics materially affect quality; create a human-reviewed, diacritized acceptance set before judging pronunciation.


## Upstream Python requirements supplied for this evaluation

The model's requirements file lists:

    kokoro>=0.9.4
    torch>=2.1
    soundfile
    numpy

A reference copy is kept at `requirements.upstream.txt`. These are lower bounds, not pinned versions. Do not use them as a production lockfile: first resolve a mutually compatible set for 64-bit Windows + Python 3.11, then freeze exact versions and hashes in a separate lock file.

## Windows eSpeak gate — unresolved

The model requires eSpeak-NG for its Egyptian phonemiser. Do not assume that installing the standard Windows MSI is sufficient: the upstream phonemizer documentation notes Windows installation caveats, and its Arabic backend test is skipped on Windows because Arabic is not supported by that MSI build. KemeTone's custom EgyptianG2P may use a different path, so this does not yet prove KemeTone fails; it means the exact KemeTone G2P call must be smoke-tested on clean Windows with the intended bundled DLL and data files before any installer integration.

No eSpeak-NG DLL, data package, model weights, or Python runtime dependencies are bundled by this benchmark harness.

## Windows bundled eSpeak candidate — research only

A possible isolated Windows x64 candidate is `espeakng-loader` 0.2.4. Its published Windows x64 wheel is about 9.4 MB and exposes both a DLL path and an eSpeak-NG data path. The package's documented Phonemizer integration explicitly sets both paths. This does **not** establish compatibility with KemeTone's custom `EgyptianG2P`.

Important integration questions remain:
- KemeTone's model card documents `KEMETONE_ESPEAK_LIB` as a path to `libespeak-ng.so`; it does not document Windows DLL behavior.
- The exact `EgyptianG2P` source implementation has not yet been inspected, so we cannot confirm whether it uses that environment variable directly, imports Phonemizer, or initializes the native library another way.
- The official Windows MSI commonly names its DLL `libespeak-ng.dll`; some bundled loaders use a different name. Do not hardcode either name: pass the actual DLL path explicitly and test the exact DLL/data pair together.
- The loader project is MIT, but its bundled eSpeak-NG native library is GPL-3.0-or-later. Bundling it with a commercial installer requires a deliberate license/compliance review and distribution of the applicable notices/source or corresponding source as required. This is a release gate, not a reason to silently include it.

Do not add this package, its DLL, or its data to the POS runtime or installer yet. First inspect the exact KemeTone G2P source, then test the intended DLL + data pair in a disposable Windows x64 / Python 3.11 environment.

## G2P-only Windows smoke test (no model weights)

Before downloading/loading the 327 MB TTS weights, verify that the custom Egyptian frontend can initialize with a specific local eSpeak-NG DLL and matching data directory. This test requires the local KemeTone snapshot (including its `kemetone/` package), the already-reviewed Python dependencies, and the intended eSpeak-NG files. It does not load PyTorch model weights or generate speech.

Example PowerShell command after installing the isolated dependencies (use the actual DLL filename present on disk; the official MSI commonly uses `libespeak-ng.dll`):

    python tools\kemetone-benchmark\g2p_smoke_test.py --model-dir "D:\AI\KemeTone" --espeak-lib "D:\AI\eSpeak\libespeak-ng.dll" --espeak-data "D:\AI\eSpeak\espeak-ng-data" --report "D:\AI\KemeTone\g2p-report.json"

The test sets both `KEMETONE_ESPEAK_LIB` and `KEMETONE_ESPEAK_DATA`. This is important: KemeTone imports `misaki.espeak`, which initializes its own default library/data pair; `runtime.py` then reapplies the explicit KemeTone paths. Setting only the Phonemizer variables or calling the wrapper setters before Misaki imports is not sufficient to prove the requested data directory remains selected.

The script prints and saves the phoneme output and initialization/conversion time. Keep the report with the tested DLL/data versions. Do not treat a pass as proof of TTS audio quality or permission to redistribute GPL components.
