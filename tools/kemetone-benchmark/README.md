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
