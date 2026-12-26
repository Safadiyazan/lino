PYTHON ?= python3
export PYTHONPATH := .

.PHONY: all test data eval dry-run adk-eval adk-dry-run

all: data eval test dry-run adk-eval adk-dry-run

data:
	$(PYTHON) -m lino_ml.dataset_gen \
		--seed 42 \
		--train-size 1800 \
		--val-size 250 \
		--eval-size 150 \
		--output-dir data/generated \
		--golden-output data/golden_eval.jsonl

eval:
	$(PYTHON) -m lino_ml.eval_harness \
		--eval-file data/golden_eval.jsonl \
		--baselines level0,level1 \
		--report-out reports/baseline_eval_report.md

adk-eval:
	$(PYTHON) -m lino_adk.eval_trajectories \
		--eval-file data/golden_eval.jsonl \
		--provider level1-deterministic \
		--report-out reports/adk_baseline_report.md \
		--min-abstention-recall 0.95

test:
	$(PYTHON) -m unittest discover -s tests -p 'test_*.py' -v

dry-run:
	$(PYTHON) training/train_qlora.py \
		--config training/configs/qwen3_1_7b_qlora.yaml \
		--train-file data/generated/train.jsonl \
		--val-file data/generated/val.jsonl \
		--dry-run
	$(PYTHON) training/export_webllm_and_gguf.py \
		--model-dir outputs/qwen3-1.7b-lino \
		--base-model Qwen/Qwen3-1.7B \
		--dry-run
	$(PYTHON) scripts/enrich_with_teacher.py \
		--input data/generated/train.jsonl \
		--output data/generated/train_teacher.jsonl \
		--limit 5 \
		--dry-run

adk-dry-run:
	$(PYTHON) -m lino_adk.colab_utils --dry-run
