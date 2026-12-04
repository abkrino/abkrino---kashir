#!/usr/bin/env python3
"""One-shot, offline KemeTone worker for ABKRINO POS.

The process is intentionally short-lived: load the model, synthesize one WAV,
write a machine-readable result, then exit so Windows can reclaim its memory.
No network access or CUDA is used.
"""
from __future__ import annotations

import argparse
import ctypes
import json
import os
import sys
import time
import traceback
from pathlib import Path


def emit(payload: dict, code: int = 0) -> int:
    sys.stdout.write(json.dumps(payload, ensure_ascii=False) + "\n")
    sys.stdout.flush()
    return code


def lower_process_priority() -> None:
    if os.name != "nt":
        return
    try:
        # BELOW_NORMAL_PRIORITY_CLASS = 0x00004000
        ctypes.windll.kernel32.SetPriorityClass(
            ctypes.windll.kernel32.GetCurrentProcess(), 0x00004000
        )
    except Exception:
        pass


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model-dir", required=True, type=Path)
    parser.add_argument("--espeak-lib", required=True, type=Path)
    parser.add_argument("--espeak-data", required=True, type=Path)
    parser.add_argument("--threads", type=int, default=2)
    args = parser.parse_args()

    started = time.perf_counter()
    model_dir = args.model_dir.resolve()
    espeak_lib = args.espeak_lib.resolve()
    espeak_data = args.espeak_data.resolve()

    try:
        request = json.loads(sys.stdin.buffer.readline().decode("utf-8"))
        text = request.get("text") if isinstance(request, dict) else None
        output_path = Path(request.get("output_path", "")) if isinstance(request, dict) else None
        if not isinstance(text, str) or not text.strip():
            return emit({"ok": False, "error": "نص الإعلان فارغ."}, 2)
        if len(text) > 700:
            return emit({"ok": False, "error": "الحد الأقصى لنص الإعلان 700 حرف."}, 2)
        if not output_path or not str(output_path):
            return emit({"ok": False, "error": "مسار ملف الصوت غير صالح."}, 2)
        if not 1 <= args.threads <= 4:
            return emit({"ok": False, "error": "عدد خيوط المعالجة خارج النطاق."}, 2)

        config = model_dir / "config.json"
        weights = model_dir / "kemetone.pth"
        voice = model_dir / "voices" / "kemetone.pt"
        required = (config, weights, voice, espeak_lib)
        missing = [str(path) for path in required if not path.is_file()]
        if not espeak_data.is_dir():
            missing.append(str(espeak_data))
        if missing:
            return emit({"ok": False, "error": "ملفات محرك KemeTone غير مكتملة.", "missing": missing}, 3)

        # Keep the DLL search handle alive until the process exits.
        dll_handle = os.add_dll_directory(str(espeak_lib.parent)) if os.name == "nt" else None
        os.environ["HF_HUB_OFFLINE"] = "1"
        os.environ["TRANSFORMERS_OFFLINE"] = "1"
        os.environ["KEMETONE_ESPEAK_LIB"] = str(espeak_lib)
        os.environ["KEMETONE_ESPEAK_DATA"] = str(espeak_data)
        os.environ["PHONEMIZER_ESPEAK_LIBRARY"] = str(espeak_lib)
        os.environ["PHONEMIZER_ESPEAK_DATA_PATH"] = str(espeak_data)
        os.environ["CUDA_VISIBLE_DEVICES"] = ""

        lower_process_priority()

        # The model folder carries the exact EgyptianG2P package and lexicons.
        model_dir_str = str(model_dir)
        if model_dir_str not in sys.path:
            sys.path.insert(0, model_dir_str)

        # Imports are deliberately delayed until after offline/native-library setup.
        import numpy as np
        import soundfile as sf
        import torch
        from kokoro import KModel

        # Prefer eSpeak's native Arabic voice (sem\\ar). The first Arabic
        # entries may be MBROLA voices, which require a separate runtime DLL
        # and are intentionally not bundled with this offline application.
        from phonemizer.backend.espeak.wrapper import EspeakWrapper

        _original_available_voices = EspeakWrapper.available_voices

        def _available_voices_without_arabic_mbrola(self, *voice_args, **voice_kwargs):
            voices = _original_available_voices(self, *voice_args, **voice_kwargs)
            return [
                voice for voice in voices
                if not (
                    getattr(voice, "language", None) == "ar"
                    and str(getattr(voice, "identifier", "")).startswith("mb\\\\")
                )
            ]

        EspeakWrapper.available_voices = _available_voices_without_arabic_mbrola

        from kemetone import EgyptianG2P

        torch.set_num_threads(args.threads)
        try:
            torch.set_num_interop_threads(1)
        except RuntimeError:
            pass

        g2p = EgyptianG2P()
        model = KModel(
            repo_id="Rabe3/kemetone",
            config=str(config),
            model=str(weights),
        ).to("cpu").eval()
        voice_tensor = torch.load(voice, map_location="cpu", weights_only=True)

        phonemes = g2p(text.strip())
        if not isinstance(phonemes, str) or not phonemes.strip():
            raise RuntimeError("تعذر تحويل النص العربي إلى أصوات.")
        voice_index = len(phonemes) - 1
        if voice_index < 0 or voice_index >= int(voice_tensor.shape[0]):
            raise ValueError("نص الإعلان أطول من الحد الذي يدعمه نموذج الصوت. قسّم الإعلان إلى جمل أقصر.")

        with torch.inference_mode():
            audio = model(phonemes, voice_tensor[voice_index])
        if not hasattr(audio, "detach"):
            raise TypeError("أعاد محرك KemeTone نتيجة صوت غير متوقعة.")
        samples = audio.detach().to("cpu").float().numpy().reshape(-1)
        if samples.size == 0 or not np.isfinite(samples).all():
            raise RuntimeError("ملف الصوت الناتج فارغ أو يحتوي قيماً غير صالحة.")

        output_path.parent.mkdir(parents=True, exist_ok=True)
        sf.write(str(output_path), samples, 24000, subtype="PCM_16")
        info = sf.info(str(output_path))
        if info.frames <= 0 or info.samplerate != 24000 or info.channels != 1:
            raise RuntimeError("ملف WAV الناتج لا يطابق مواصفات KemeTone.")

        return emit({
            "ok": True,
            "duration_seconds": round(info.duration, 3),
            "sample_rate": info.samplerate,
            "channels": info.channels,
            "generation_seconds": round(time.perf_counter() - started, 3),
        })
    except Exception as exc:
        traceback.print_exc(file=sys.stderr)
        return emit({
            "ok": False,
            "error": str(exc) or type(exc).__name__,
            "error_type": type(exc).__name__,
        }, 1)


if __name__ == "__main__":
    raise SystemExit(main())
