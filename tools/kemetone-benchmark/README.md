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

A reference copy is kept at \`requirements.upstream.txt\`. These are lower bounds, not pinned versions. Do not use them as a production lockfile: first resolve a mutually compatible set for 64-bit Windows + Python 3.11, then freeze exact versions and hashes in a separate lock file.

## Windows eSpeak gate — unresolved

The model requires eSpeak-NG for its Egyptian phonemiser. Do not assume that installing the standard Windows MSI is sufficient: the upstream phonemizer documentation notes Windows installation caveats, and its Arabic backend test is skipped on Windows because Arabic is not supported by that MSI build. KemeTone's custom EgyptianG2P may use a different path, so this does not yet prove KemeTone fails; it means the exact KemeTone G2P call must be smoke-tested on clean Windows with the intended bundled DLL and data files before any installer integration.

No eSpeak-NG DLL, data package, model weights, or Python runtime dependencies are bundled by this benchmark harness.
