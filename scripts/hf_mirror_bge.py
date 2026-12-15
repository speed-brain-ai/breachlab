"""Host the BGE-M3 model for BreachLab on your own Hugging Face account.

Downloads the files BreachLab needs from the ONNX conversion Xenova/bge-m3
(about 570 MB: int8 model, tokenizer, config), adds a model card that keeps
the original MIT license and credits BAAI and the conversion, and uploads
everything to your repository. BreachLab loads speed-brain-ai/bge-m3-onnx by
default and falls back to Xenova/bge-m3 as long as your copy does not exist.

    pip install -U huggingface_hub
    hf auth login                       # or set HF_TOKEN
    python scripts/hf_mirror_bge.py
    python scripts/hf_mirror_bge.py --repo speed-brain-ai/bge-m3-onnx
"""
import argparse, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = 'Xenova/bge-m3'
FILES = ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'special_tokens_map.json', 'onnx/model_quantized.onnx*']

CARD = """---
license: mit
base_model: BAAI/bge-m3
library_name: transformers.js
pipeline_tag: feature-extraction
tags:
- sentence-similarity
- multilingual
- onnx
---

# BGE-M3 (ONNX, int8) for BreachLab

Copy of the int8-quantised ONNX conversion of [BAAI/bge-m3](https://huggingface.co/BAAI/bge-m3),
taken from [{source}](https://huggingface.co/{source}). It is hosted here for the local semantic search of
[BreachLab](https://github.com/speed-brain-ai/breachlab) (Transformers.js, CPU, CLS pooling, normalised vectors).

The model is unchanged. It keeps its original license: **MIT License**, by BAAI (Beijing Academy of
Artificial Intelligence). Please cite the original work:

    @misc{{bge-m3,
      title={{BGE M3-Embedding: Multi-Lingual, Multi-Functionality, Multi-Granularity Text Embeddings Through Self-Knowledge Distillation}},
      author={{Jianlv Chen and Shitao Xiao and Peitian Zhang and Kun Luo and Defu Lian and Zheng Liu}},
      year={{2024}}, eprint={{2402.03216}}, archivePrefix={{arXiv}}
    }}

Files: config.json, tokenizer files and onnx/model_quantized.onnx.
"""


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--repo', default='speed-brain-ai/bge-m3-onnx')
    ap.add_argument('--private', action='store_true', help='private repository (BreachLab then cannot download it without a token)')
    a = ap.parse_args()
    from huggingface_hub import HfApi, snapshot_download, hf_hub_download

    local = ROOT / 'build' / 'hf-bge-m3'
    print(f'Downloading {SOURCE} (about 570 MB) to {local} …')
    snapshot_download(SOURCE, allow_patterns=FILES, local_dir=str(local))
    (local / 'README.md').write_text(CARD.format(source=SOURCE), encoding='utf-8')
    try:  # the original license file, if the source repository has one
        lic = hf_hub_download('BAAI/bge-m3', 'LICENSE')
        (local / 'LICENSE').write_bytes(Path(lic).read_bytes())
    except Exception:
        print('BAAI/bge-m3 has no LICENSE file; the model card states the MIT license.')
    api = HfApi()
    me = api.whoami()
    spaces = [me.get('name')] + [o.get('name') for o in me.get('orgs', [])]
    print(f"Signed in as {me.get('name')} (organisations: {', '.join(spaces[1:]) or 'none'})")
    if a.repo.split('/')[0] not in spaces:
        sys.exit(f'This token cannot write to "{a.repo.split("/")[0]}". Sign in with a write token of that account, '
                 f'or use --repo {me.get("name")}/{a.repo.split("/")[1]} and set the same repository in Settings → Search and data.')
    api.create_repo(a.repo, repo_type='model', private=a.private, exist_ok=True)
    api.upload_folder(folder_path=str(local), repo_id=a.repo, repo_type='model', commit_message=f'Copy of {SOURCE} (ONNX int8) for BreachLab', ignore_patterns=['.cache/*', '.cache/**'])
    print(f'Done: https://huggingface.co/{a.repo}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
