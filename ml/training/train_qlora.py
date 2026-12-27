#!/usr/bin/env python3
"""Turnkey Unsloth + TRL QLoRA fine-tuning script for Qwen3-1.7B / Qwen3-4B.

Supports `--dry-run` on CPU-only machines to validate config and JSONL datasets
without importing GPU libraries (`torch`, `unsloth`, `trl`).
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any


def _parse_simple_yaml(path: Path) -> dict[str, Any]:
    """Minimal YAML loader fallback so `--dry-run` works on stdlib-only Python."""
    try:
        import yaml  # type: ignore

        return yaml.safe_load(path.read_text(encoding="utf-8"))
    except ImportError:
        result: dict[str, Any] = {}
        current: dict[str, Any] | None = None
        for raw in path.read_text(encoding="utf-8").splitlines():
            line = raw.split("#", 1)[0].rstrip()
            if not line.strip():
                continue
            if not line.startswith(" ") and line.endswith(":"):
                key = line[:-1].strip()
                result[key] = {}
                current = result[key]
            elif line.startswith("  ") and ":" in line and current is not None:
                k, v = line.strip().split(":", 1)
                current[k.strip()] = v.strip()
            elif ":" in line:
                k, v = line.split(":", 1)
                result[k.strip()] = v.strip()
        return result


def validate_dataset(path: Path) -> int:
    if not path.exists():
        raise FileNotFoundError(f"Dataset not found: {path}")
    count = 0
    with path.open("r", encoding="utf-8") as fh:
        for line_no, line in enumerate(fh, start=1):
            if not line.strip():
                continue
            row = json.loads(line)
            msgs = row.get("messages")
            if not isinstance(msgs, list) or len(msgs) != 3:
                raise ValueError(f"{path}:{line_no} must contain 3 ChatML messages.")
            if [m.get("role") for m in msgs] != ["system", "user", "assistant"]:
                raise ValueError(f"{path}:{line_no} invalid message role ordering.")
            json.loads(msgs[2]["content"])
            count += 1
    return count


def main() -> None:
    parser = argparse.ArgumentParser(description="Train Lino CAD DSL QLoRA adapter on Qwen3-1.7B/4B.")
    parser.add_argument("--config", type=Path, required=True)
    parser.add_argument("--train-file", type=Path, required=True)
    parser.add_argument("--val-file", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, default=Path("ml/outputs/qwen3-1.7b-lino"))
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    cfg = _parse_simple_yaml(args.config)
    n_train = validate_dataset(args.train_file)
    n_val = validate_dataset(args.val_file)

    if args.dry_run:
        print(f"[DRY-RUN OK] model={cfg.get('model_name')} max_seq_len={cfg.get('max_seq_len')}")
        print(f"[DRY-RUN OK] train={n_train} rows ({args.train_file}), val={n_val} rows ({args.val_file})")
        print(f"[DRY-RUN OK] output_dir={args.output_dir}")
        print("[DRY-RUN OK] Ready for GPU execution via: python3 ml/training/train_qlora.py (Colab/Kaggle).")
        return

    # GPU/CPU execution path (requires requirements-train.txt)
    # Import unsloth before trl/transformers/peft so all optimizations apply cleanly.
    import inspect
    from unsloth import FastLanguageModel  # type: ignore
    from datasets import load_dataset  # type: ignore
    from trl import SFTConfig, SFTTrainer  # type: ignore

    model, tokenizer = FastLanguageModel.from_pretrained(
        model_name=cfg["model_name"],
        max_seq_length=int(cfg["max_seq_len"]),
        load_in_4bit=bool(cfg.get("load_in_4bit", True)),
    )
    lora_cfg = cfg["lora"]
    model = FastLanguageModel.get_peft_model(
        model,
        r=int(lora_cfg["r"]),
        lora_alpha=int(lora_cfg["lora_alpha"]),
        lora_dropout=float(lora_cfg.get("lora_dropout", 0.05)),
        target_modules=list(lora_cfg["target_modules"]),
        bias="none",
        use_gradient_checkpointing="unsloth",
        random_state=int(cfg["training"]["seed"]),
    )

    train_ds = load_dataset("json", data_files=str(args.train_file), split="train")
    val_ds = load_dataset("json", data_files=str(args.val_file), split="train")

    def format_chat(example: dict[str, Any]) -> dict[str, str]:
        return {"text": tokenizer.apply_chat_template(example["messages"], tokenize=False, add_generation_prompt=False)}

    train_ds = train_ds.map(format_chat)
    val_ds = val_ds.map(format_chat)

    tr = cfg["training"]
    use_assistant_only = bool(tr.get("assistant_only_loss", True))
    data_collator = None
    use_unsloth_responses_only = False
    if use_assistant_only:
        try:
            from trl import DataCollatorForCompletionOnlyLM  # type: ignore

            data_collator = DataCollatorForCompletionOnlyLM(
                response_template="<|im_start|>assistant\n",
                tokenizer=tokenizer,
            )
        except ImportError:
            use_unsloth_responses_only = True

    import torch  # type: ignore

    use_bf16 = bool(torch.cuda.is_available() and torch.cuda.is_bf16_supported())
    use_fp16 = bool(torch.cuda.is_available() and not use_bf16)

    sft_cfg_params = inspect.signature(SFTConfig.__init__).parameters
    sft_kwargs: dict[str, Any] = {
        "output_dir": str(args.output_dir),
        "num_train_epochs": int(tr["epochs"]),
        "per_device_train_batch_size": int(tr["per_device_train_batch_size"]),
        "gradient_accumulation_steps": int(tr["gradient_accumulation_steps"]),
        "learning_rate": float(tr["learning_rate"]),
        "lr_scheduler_type": str(tr["lr_scheduler_type"]),
        "weight_decay": float(tr["weight_decay"]),
        "logging_steps": int(tr["logging_steps"]),
        "eval_strategy": str(tr["eval_strategy"]),
        "save_strategy": str(tr["save_strategy"]),
        "seed": int(tr["seed"]),
        "dataset_text_field": "text",
        "bf16": use_bf16,
        "fp16": use_fp16,
        "report_to": "none",
    }
    warmup_ratio = float(tr.get("warmup_ratio", 0.0))
    if "warmup_ratio" in sft_cfg_params:
        sft_kwargs["warmup_ratio"] = warmup_ratio
    elif "warmup_steps" in sft_cfg_params and warmup_ratio > 0:
        eff_batch = max(1, int(tr["per_device_train_batch_size"]) * int(tr["gradient_accumulation_steps"]))
        total_steps = max(1, (len(train_ds) // eff_batch) * int(tr["epochs"]))
        sft_kwargs["warmup_steps"] = max(1, int(round(total_steps * warmup_ratio)))
    if "max_seq_length" in sft_cfg_params:
        sft_kwargs["max_seq_length"] = int(cfg["max_seq_len"])
    elif "max_length" in sft_cfg_params:
        sft_kwargs["max_length"] = int(cfg["max_seq_len"])
    sft_args = SFTConfig(**sft_kwargs)

    trainer_params = inspect.signature(SFTTrainer.__init__).parameters
    trainer_kwargs: dict[str, Any] = {
        "model": model,
        "train_dataset": train_ds,
        "eval_dataset": val_ds,
        "args": sft_args,
    }
    if "processing_class" in trainer_params:
        trainer_kwargs["processing_class"] = tokenizer
    else:
        trainer_kwargs["tokenizer"] = tokenizer
    if data_collator is not None and "data_collator" in trainer_params:
        trainer_kwargs["data_collator"] = data_collator

    trainer = SFTTrainer(**trainer_kwargs)
    if use_unsloth_responses_only:
        try:
            from unsloth.chat_templates import train_on_responses_only  # type: ignore

            trainer = train_on_responses_only(
                trainer,
                instruction_part="<|im_start|>user\n",
                response_part="<|im_start|>assistant\n",
            )
        except Exception as exc:
            print(f"[WARN] Could not enable train_on_responses_only ({exc}); proceeding with standard SFT loss.")

    trainer.train()
    args.output_dir.mkdir(parents=True, exist_ok=True)
    model.save_pretrained_merged(str(args.output_dir / "merged_hf"), tokenizer, save_method="merged_16bit")
    print(f"[DONE] Saved merged HF checkpoint to {args.output_dir / 'merged_hf'}")


if __name__ == "__main__":
    main()
