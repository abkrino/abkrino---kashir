#!/usr/bin/env python3
"""Isolated CPU-only KemeTone benchmark. Does not modify or import the POS app."""
from __future__ import annotations
import argparse, json, os, platform, sys, time
from pathlib import Path

PROCESS_BOOT = time.perf_counter()

def peak_working_set_mb():
    if os.name != "nt":
        return None
    import ctypes
    from ctypes import wintypes
    class PMC(ctypes.Structure):
        _fields_ = [("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD),
            ("PeakWorkingSetSize", ctypes.c_size_t), ("WorkingSetSize", ctypes.c_size_t),
            ("QuotaPeakPagedPoolUsage", ctypes.c_size_t), ("QuotaPagedPoolUsage", ctypes.c_size_t),
            ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t), ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
            ("PagefileUsage", ctypes.c_size_t), ("PeakPagefileUsage", ctypes.c_size_t)]
    counters = PMC()
    counters.cb = ctypes.sizeof(counters)
    ok = ctypes.windll.psapi.GetProcessMemoryInfo(
        ctypes.windll.kernel32.GetCurrentProcess(), ctypes.byref(counters), counters.cb)
    return counters.PeakWorkingSetSize / (1024 * 1024) if ok else None

def main():
    p = argparse.ArgumentParser(description="Isolated local CPU-only KemeTone benchmark.")
    p.add_argument("--model-dir", required=True, type=Path)
    p.add_argument("--voice", type=Path)
    p.add_argument("--prompts", required=True, type=Path, help="UTF-8 JSON array of objects with id and text.")
    p.add_argument("--output-dir", type=Path, default=Path("kemetone-benchmark-output"))
    p.add_argument("--threads", type=int, default=4)
    p.add_argument("--report", type=Path, default=Path("kemetone-benchmark-report.json"))
    a = p.parse_args()
    root = a.model_dir.resolve()
    config, weights = root / "config.json", root / "kemetone.pth"
    voice = (a.voice or root / "voices" / "kemetone.pt").resolve()
    for f in (config, weights, voice, a.prompts.resolve()):
        if not f.is_file():
            p.error(f"Required file not found: {f}")
    if not 1 <= a.threads <= 32:
        p.error("--threads must be between 1 and 32")
    prompts = json.loads(a.prompts.read_text(encoding="utf-8"))
    if not isinstance(prompts, list) or not prompts:
        p.error("Prompts file must be a non-empty JSON array.")
    for i, item in enumerate(prompts):
        if not isinstance(item, dict) or not isinstance(item.get("text"), str) or not item["text"].strip():
            p.error(f"Prompt {i} must have a non-empty text field.")
    sys.path.insert(0, str(root))
    os.environ.setdefault("HF_HUB_OFFLINE", "1")
    import torch
    import soundfile as sf
    from kokoro import KModel
    from kemetone import EgyptianG2P
    torch.set_num_threads(a.threads)
    try:
        torch.set_num_interop_threads(1)
    except RuntimeError:
        pass
    a.output_dir.mkdir(parents=True, exist_ok=True)
    machine = {"python": sys.version.split()[0], "platform": platform.platform(),
        "processor": platform.processor(), "logical_cpu_count": os.cpu_count(),
        "torch": torch.__version__, "cuda_available_but_unused": bool(torch.cuda.is_available()),
        "torch_threads": torch.get_num_threads(),
        "espeak_library_env_set": bool(os.environ.get("KEMETONE_ESPEAK_LIB"))}
    init_wall, init_cpu = time.perf_counter(), time.process_time()
    g2p = EgyptianG2P()
    model = KModel(repo_id="Rabe3/kemetone", config=str(config), model=str(weights)).to("cpu").eval()
    voice_tensor = torch.load(voice, map_location="cpu", weights_only=True)
    init_seconds = time.perf_counter() - init_wall
    init_cpu_seconds = time.process_time() - init_cpu
    rows, first_audio = [], None
    for i, item in enumerate(prompts):
        pid, text = str(item.get("id") or f"prompt_{i+1}"), item["text"].strip()
        wall, cpu = time.perf_counter(), time.process_time()
        with torch.inference_mode():
            phonemes = g2p(text)
            if not phonemes:
                raise RuntimeError(f"Empty G2P output for {pid}")
            audio = model(phonemes, voice_tensor[len(phonemes)-1])
        if not hasattr(audio, "detach"):
            raise TypeError(f"Unexpected audio result for {pid}: {type(audio)!r}")
        samples = audio.detach().to("cpu").float().numpy().reshape(-1)
        if samples.size == 0:
            raise RuntimeError(f"Empty audio for {pid}")
        wav = a.output_dir / f"{pid}.wav"
        sf.write(str(wav), samples, 24000, subtype="PCM_16")
        elapsed, cpu_elapsed = time.perf_counter()-wall, time.process_time()-cpu
        duration = samples.size / 24000
        if first_audio is None:
            first_audio = time.perf_counter() - PROCESS_BOOT
        row = {"id": pid, "input_characters": len(text), "phoneme_characters": len(phonemes),
            "generation_seconds": round(elapsed, 3), "process_cpu_seconds": round(cpu_elapsed, 3),
            "approx_process_cpu_percent": round(cpu_elapsed/elapsed*100, 1) if elapsed else None,
            "audio_seconds": round(duration, 3),
            "real_time_factor": round(elapsed/duration, 3) if duration else None,
            "wav_bytes": wav.stat().st_size, "wav_path": str(wav.resolve()),
            "sample_rate": 24000, "channels": 1}
        rows.append(row)
        print(f"{pid}: {elapsed:.2f}s generation / {duration:.2f}s audio (RTF {elapsed/duration:.2f})")
    peak = peak_working_set_mb()
    report = {"status": "completed", "mode": "CPU-only", "machine": machine,
        "model_files": {f.name: f.stat().st_size for f in (config, weights, voice)},
        "model_directory_bytes": sum(f.stat().st_size for f in root.rglob("*") if f.is_file()),
        "model_and_g2p_ready_seconds": round(init_seconds, 3),
        "model_and_g2p_cpu_seconds": round(init_cpu_seconds, 3),
        "process_start_to_first_wav_seconds": round(first_audio, 3) if first_audio is not None else None,
        "peak_working_set_mb": round(peak, 1) if peak is not None else None,
        "results": rows,
        "limitations": ["CPU percentage is process CPU time divided by wall time, not sampled system CPU.",
            "Peak working set includes Python, PyTorch, model and G2P.",
            "Cashier UI responsiveness and cancellation latency are not measured.",
            "Human listening review and clean-machine offline testing remain required."]}
    a.report.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Report: {a.report.resolve()}")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
