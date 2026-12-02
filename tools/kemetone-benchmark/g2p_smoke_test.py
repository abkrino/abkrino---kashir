#!/usr/bin/env python3
"""Windows-first isolated KemeTone EgyptianG2P smoke test; does not load TTS weights."""
from __future__ import annotations

import argparse
import json
import os
import platform
import sys
import time
from pathlib import Path


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Smoke-test KemeTone EgyptianG2P with an explicit local eSpeak-NG DLL and matching data folder."
    )
    parser.add_argument("--model-dir", required=True, type=Path,
                        help="Local KemeTone snapshot root containing the kemetone/ package.")
    parser.add_argument("--espeak-lib", required=True, type=Path,
                        help="Full path to the eSpeak-NG DLL (official Windows MSI commonly uses libespeak-ng.dll).")
    parser.add_argument("--espeak-data", required=True, type=Path,
                        help="Full path to the matching espeak-ng-data directory.")
    parser.add_argument("--text", default="النَّهَارْدَه الْجَوّ حِلْو أَوِي",
                        help="One short, diacritized Egyptian Arabic test phrase.")
    parser.add_argument("--report", type=Path, default=Path("kemetone-g2p-smoke-report.json"))
    args = parser.parse_args()

    model_dir = args.model_dir.resolve()
    library = args.espeak_lib.resolve()
    data_dir = args.espeak_data.resolve()
    package_dir = model_dir / "kemetone"

    if not package_dir.is_dir():
        parser.error(f"KemeTone package directory not found: {package_dir}")
    if not library.is_file():
        parser.error(f"eSpeak-NG library file not found: {library}")
    if not data_dir.is_dir():
        parser.error(f"eSpeak-NG data directory not found: {data_dir}")
    if not args.text.strip():
        parser.error("--text must not be empty")

    # Keep the DLL search handle alive for the lifetime of this process on Windows.
    dll_directory_handle = None
    if os.name == "nt":
        dll_directory_handle = os.add_dll_directory(str(library.parent))

    # KemeTone's runtime.py reads both KEMETONE_ESPEAK_LIB and
    # KEMETONE_ESPEAK_DATA after importing misaki.espeak. Set both so its
    # post-import override restores the exact DLL/data pair requested here.
    os.environ["KEMETONE_ESPEAK_LIB"] = str(library)
    os.environ["KEMETONE_ESPEAK_DATA"] = str(data_dir)
    os.environ["PHONEMIZER_ESPEAK_LIBRARY"] = str(library)
    os.environ["PHONEMIZER_ESPEAK_DATA_PATH"] = str(data_dir)

    sys.path.insert(0, str(model_dir))

    started = time.perf_counter()
    try:
        # Importing the wrapper alone does not import misaki.espeak. The
        # KemeTone runtime then imports misaki and reapplies the explicit
        # KEMETONE_* paths after Misaki's default loader configuration.
        from kemetone import EgyptianG2P

        g2p = EgyptianG2P()
        phonemes = g2p(args.text)
        elapsed = time.perf_counter() - started
        if not isinstance(phonemes, str) or not phonemes.strip():
            raise RuntimeError(f"EgyptianG2P returned empty or unexpected output: {phonemes!r}")

        report = {
            "status": "passed",
            "platform": platform.platform(),
            "python": sys.version.split()[0],
            "text": args.text,
            "phonemes": phonemes,
            "g2p_initialization_and_conversion_seconds": round(elapsed, 4),
            "espeak_library": str(library),
            "espeak_data": str(data_dir),
            "model_frontend": str(package_dir),
            "tts_model_weights_loaded": False,
            "network_required_by_this_test": False,
            "notes": [
                "This test verifies G2P initialization and phoneme output only.",
                "It does not load KemeTone weights or generate audio.",
                "A passing result does not establish audio quality, installer compatibility, or commercial redistribution rights."
            ]
        }
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 0
    except Exception as exc:
        report = {
            "status": "failed",
            "platform": platform.platform(),
            "python": sys.version.split()[0],
            "text": args.text,
            "error_type": type(exc).__name__,
            "error": str(exc),
            "espeak_library": str(library),
            "espeak_data": str(data_dir),
            "tts_model_weights_loaded": False
        }
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        print(json.dumps(report, ensure_ascii=False, indent=2), file=sys.stderr)
        return 1
    finally:
        if dll_directory_handle is not None:
            dll_directory_handle.close()


if __name__ == "__main__":
    raise SystemExit(main())
