#!/usr/bin/env python3
"""Export fine-tuned Qwen3 checkpoint to MLC WebLLM (q4f16_1 WebGPU) and GGUF (Q4_K_M Ollama).

Supports `--dry-run` to inspect and verify the full export command graph on CPU.
"""

from __future__ import annotations

import argparse
import shlex
import subprocess
from pathlib import Path


def build_commands(model_dir: Path, out_dir: Path, mlc_quant: str, gguf_quant: str) -> list[list[str]]:
    merged_dir = model_dir / "merged_hf"
    mlc_out = out_dir / f"webllm-{mlc_quant}"
    return [
        [
            "mlc_llm",
            "convert_weight",
            str(merged_dir),
            "--quantization",
            mlc_quant,
            "-o",
            str(mlc_out),
        ],
        [
            "mlc_llm",
            "gen_config",
            str(merged_dir),
            "--quantization",
            mlc_quant,
            "--conv-template",
            "qwen2",
            "--context-window-size",
            "1024",
            "-o",
            str(mlc_out),
        ],
        [
            "python3",
            "-c",
            (
                "from unsloth import FastLanguageModel; "
                f"m,t = FastLanguageModel.from_pretrained({str(merged_dir)!r}); "
                f"m.save_pretrained_gguf({str(out_dir / 'gguf')!r}, t, quantization_method={gguf_quant!r})"
            ),
        ],
    ]


def render_ollama_modelfile(gguf_filename: str) -> str:
    return "\n".join(
        [
            f"FROM ./{gguf_filename}",
            "PARAMETER temperature 0",
            "PARAMETER num_ctx 1024",
            'SYSTEM "You are Lino, a deterministic 2D CAD compiler. Output ONLY schema_version 1.0.0 JSON."',
        ]
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Export Lino Qwen3 checkpoint to MLC WebLLM + GGUF/Ollama.")
    parser.add_argument("--model-dir", type=Path, required=True)
    parser.add_argument("--base-model", type=str, default="Qwen/Qwen3-1.7B")
    parser.add_argument("--out-dir", type=Path, default=Path("ml/outputs/exported"))
    parser.add_argument("--mlc-quant", type=str, default="q4f16_1")
    parser.add_argument("--gguf-quant", type=str, default="q4_k_m")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    cmds = build_commands(args.model_dir, args.out_dir, args.mlc_quant, args.gguf_quant)
    modelfile = render_ollama_modelfile(f"{args.base_model.split('/')[-1].lower()}-{args.gguf_quant}.gguf")

    if args.dry_run:
        print(f"[DRY-RUN OK] base_model={args.base_model} mlc_quant={args.mlc_quant} gguf_quant={args.gguf_quant}")
        for idx, cmd in enumerate(cmds, start=1):
            print(f"  Step {idx}: {shlex.join(cmd)}")
        print("  Ollama Modelfile preview:")
        for line in modelfile.splitlines():
            print(f"    {line}")
        return

    args.out_dir.mkdir(parents=True, exist_ok=True)
    (args.out_dir / "Modelfile").write_text(modelfile + "\n", encoding="utf-8")
    for cmd in cmds:
        print(f"[RUN] {shlex.join(cmd)}")
        subprocess.run(cmd, check=True)
    print(f"[DONE] Export artifacts written under {args.out_dir}")


if __name__ == "__main__":
    main()
