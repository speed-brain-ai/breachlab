"""Deploy the BreachLab web demo to a Hugging Face Space (static Space).

    node scripts/build-space.js                       # builds build/space
    python scripts/hf_space_deploy.py                 # uploads it to speed-brain-ai/breachlab-demo

The Space shows the simulations only; AI providers, the Azure CLI, Git and the local search model
are switched off there and point to the Windows client. Old files in the Space are removed.
"""
import argparse, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--space', default='speed-brain-ai/breachlab-demo')
    ap.add_argument('--dir', default=str(ROOT / 'build' / 'space'))
    ap.add_argument('--tag', default='', help='version tag for the commit message')
    ap.add_argument('--private', action='store_true', help='create the Space as private (first deploy only)')
    a = ap.parse_args()
    folder = Path(a.dir)
    if not (folder / 'index.html').exists() or not (folder / 'README.md').exists():
        sys.exit(f'{folder} has no index.html/README.md. Run: node scripts/build-space.js')
    from huggingface_hub import HfApi
    api = HfApi()
    me = api.whoami()
    owner = a.space.split('/')[0]
    if owner not in [me.get('name')] + [o.get('name') for o in me.get('orgs', [])]:
        sys.exit(f'Signed in as {me.get("name")}: this token cannot write to "{owner}".')
    api.create_repo(a.space, repo_type='space', space_sdk='static', private=a.private, exist_ok=True)
    info = api.upload_folder(folder_path=str(folder), repo_id=a.space, repo_type='space', delete_patterns=['*'],
                             commit_message=f'BreachLab web demo {a.tag}'.strip())
    print(f'Deployed: https://huggingface.co/spaces/{a.space} ({info.oid[:8] if hasattr(info, "oid") else info})')
    return 0


if __name__ == '__main__':
    sys.exit(main())
