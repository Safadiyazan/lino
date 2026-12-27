#!/usr/bin/env python3
"""Turnkey Colab / Hosted GPU wrapper utilities for Lino ADK (stdlib core)."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any

from .config import MODEL_REGISTRY, REPO_ROOT, load_api_key

ML_DIR = REPO_ROOT / "ml"


def detect_runtime() -> dict[str, Any]:
    """Inspect runtime environment without requiring GPU packages."""
    has_gpu = False
    gpu_name = None
    try:
        out = subprocess.run(
            ["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        if out.returncode == 0 and out.stdout.strip():
            has_gpu = True
            gpu_name = out.stdout.strip().splitlines()[0]
    except (FileNotFoundError, subprocess.SubprocessError):
        pass

    return {
        "python": sys.version.split()[0],
        "has_gpu": has_gpu,
        "gpu_name": gpu_name,
        "teacher_key_present": bool(load_api_key("TEACHER_API_KEY")),
        "models": list(MODEL_REGISTRY.keys()),
        "in_hosted_notebook": "COLAB_RELEASE_TAG" in os.environ or "KAGGLE_KERNEL_RUN_TYPE" in os.environ,
    }


def _run_cmd(cmd: list[str], *, env_extra: dict[str, str] | None = None) -> None:
    env = dict(os.environ)
    env["PYTHONPATH"] = str(ML_DIR)
    env["PYTHONUNBUFFERED"] = "1"
    if env_extra:
        env.update(env_extra)
    proc = subprocess.Popen(
        cmd,
        cwd=str(REPO_ROOT),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    assert proc.stdout is not None
    for line in proc.stdout:
        print(line, end="", flush=True)
    ret = proc.wait()
    if ret != 0:
        raise subprocess.CalledProcessError(ret, cmd)


def prepare_datasets(
    output_dir: Path | None = None,
    golden_output: Path | None = None,
    *,
    train_size: int = 1800,
    val_size: int = 250,
    eval_size: int = 150,
    seed: int = 42,
) -> tuple[Path, Path, Path]:
    out_dir = output_dir or (ML_DIR / "data" / "generated")
    golden = golden_output or (ML_DIR / "data" / "golden_eval.jsonl")
    _run_cmd(
        [
            sys.executable,
            "-m",
            "lino_ml.dataset_gen",
            "--seed",
            str(seed),
            "--train-size",
            str(train_size),
            "--val-size",
            str(val_size),
            "--eval-size",
            str(eval_size),
            "--output-dir",
            str(out_dir),
            "--golden-output",
            str(golden),
        ]
    )
    return out_dir / "train.jsonl", out_dir / "val.jsonl", golden


def run_baseline_eval(eval_file: Path, report_out: Path, *, min_abstention_recall: float = 0.95) -> None:
    _run_cmd(
        [
            sys.executable,
            "-m",
            "lino_adk.eval_trajectories",
            "--eval-file",
            str(eval_file),
            "--provider",
            "level1-deterministic",
            "--report-out",
            str(report_out),
            "--min-abstention-recall",
            str(min_abstention_recall),
        ]
    )


def run_optional_teacher_distillation(
    train_file: Path,
    eval_file: Path,
    output_file: Path,
    *,
    limit: int = 200,
    dry_run: bool = False,
) -> bool:
    """Run optional offline teacher paraphrasing if TEACHER_API_KEY is set; otherwise skip cleanly."""
    if not dry_run and not load_api_key("TEACHER_API_KEY"):
        print("[SKIP] TEACHER_API_KEY not configured — skipping optional paraphrasing and keeping synthetic train set.")
        return False
    cmd = [
        sys.executable,
        "-m",
        "lino_adk.distill",
        "--input",
        str(train_file),
        "--eval-file",
        str(eval_file),
        "--output",
        str(output_file),
        "--limit",
        str(limit),
    ]
    if dry_run:
        cmd.append("--dry-run")
    _run_cmd(cmd)
    return True


def run_qwen3_training(
    model_key: str,
    train_file: Path,
    val_file: Path,
    output_dir: Path,
    *,
    dry_run: bool = False,
) -> None:
    if model_key not in ("qwen3-1.7b", "qwen3-4b"):
        raise ValueError(f"Unsupported student model key: {model_key!r}")
    cfg = REPO_ROOT / MODEL_REGISTRY[model_key]["config_path"]
    cmd = [
        sys.executable,
        str(ML_DIR / "training" / "train_qlora.py"),
        "--config",
        str(cfg),
        "--train-file",
        str(train_file),
        "--val-file",
        str(val_file),
        "--output-dir",
        str(output_dir),
    ]
    if dry_run:
        cmd.append("--dry-run")
    _run_cmd(cmd)


def export_qwen3_bundles(
    model_key: str,
    model_dir: Path,
    out_dir: Path,
    *,
    dry_run: bool = False,
) -> None:
    if model_key not in ("qwen3-1.7b", "qwen3-4b"):
        raise ValueError(f"Unsupported export model key: {model_key!r}")
    cmd = [
        sys.executable,
        str(ML_DIR / "training" / "export_webllm_and_gguf.py"),
        "--model-dir",
        str(model_dir),
        "--base-model",
        str(MODEL_REGISTRY[model_key]["repo"]),
        "--out-dir",
        str(out_dir),
    ]
    if dry_run:
        cmd.append("--dry-run")
    _run_cmd(cmd)


def write_sha256_manifest(artifact_dir: Path, manifest_path: Path | None = None) -> Path:
    """Write SHA-256 digests for every exported artifact file for R2 integrity verification."""
    out = manifest_path or (artifact_dir / "manifest.sha256.json")
    files: dict[str, dict[str, Any]] = {}
    if artifact_dir.exists():
        for p in sorted(artifact_dir.rglob("*")):
            if not p.is_file() or p.resolve() == out.resolve():
                continue
            h = hashlib.sha256()
            with p.open("rb") as fh:
                for chunk in iter(lambda: fh.read(65536), b""):
                    h.update(chunk)
            files[str(p.relative_to(artifact_dir))] = {"sha256": h.hexdigest(), "bytes": p.stat().st_size}
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"version": "1.0.0", "files": files}, indent=2) + "\n", encoding="utf-8")
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description="Verify or run the Lino ADK Colab/GPU workflow.")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--model", choices=["qwen3-1.7b", "qwen3-4b"], default="qwen3-1.7b")
    args = parser.parse_args()

    info = detect_runtime()
    print(f"[RUNTIME] {json.dumps(info)}")
    if not args.dry_run:
        print("Use lino_adk_kimi_qwen_studio.ipynb or call individual helper functions directly.")
        return

    import tempfile

    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        train_p, val_p, eval_p = prepare_datasets(root / "data", root / "golden.jsonl", train_size=24, val_size=12, eval_size=12)
        run_baseline_eval(eval_p, root / "adk_eval.md", min_abstention_recall=0.95)
        run_optional_teacher_distillation(train_p, eval_p, root / "distilled.jsonl", limit=4, dry_run=True)
        run_qwen3_training(args.model, train_p, val_p, root / "ckpt", dry_run=True)
        export_qwen3_bundles(args.model, root / "ckpt", root / "exported", dry_run=True)
        (root / "exported").mkdir(parents=True, exist_ok=True)
        manifest = write_sha256_manifest(root / "exported")
        print(f"[DRY-RUN OK] Complete ADK Colab pipeline verified; manifest={manifest.name}")


if __name__ == "__main__":
    main()
