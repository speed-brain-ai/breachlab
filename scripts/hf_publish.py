"""Refresh the BreachLab page on Hugging Face for a release.

The Windows client is downloaded from GitHub Releases only. Hugging Face gets no binaries (its ClamAV
scan marks the 860 MB nested Electron build as "unsafe"); the Hugging Face repository holds the model
card with the download link to the GitHub release, its SHA-256, the poster and the version tag.

1. From the GitHub pipeline (publish.yml), with SHA256SUMS.txt of the published GitHub release:
       python scripts/hf_publish.py --assets release --tag v2.7.1 --yes
2. By hand, reading SHA256SUMS.txt of a GitHub release (needs the GitHub CLI "gh"):
       python scripts/hf_publish.py --from-github v2.7.1
3. By hand, without checksums (the card links to SHA256SUMS.txt on GitHub):
       python scripts/hf_publish.py --tag v2.7.1

    pip install -U huggingface_hub
    hf auth login                     # or set HF_TOKEN (a write token of speed-brain-ai)
"""
import argparse, json, shutil, subprocess, sys, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def read_sums(folder: Path) -> dict:
    sums = {}
    f = folder / 'SHA256SUMS.txt'
    if f.exists():
        for line in f.read_text(encoding='ascii', errors='replace').splitlines():
            parts = line.strip().split(None, 1)
            if len(parts) == 2:
                sums[parts[1].lstrip('*')] = parts[0].lower()
    return sums


def model_card(rel: dict, tag: str, zip_name: str, zip_sha: str, cfg: dict, repo: str) -> str:
    gh = rel.get('repository', 'https://github.com/speed-brain-ai/breachlab').rstrip('/')
    tpl = (ROOT / 'huggingface' / 'README.md').read_text(encoding='utf-8')
    rep = {
        'VERSION': tag.lstrip('v'), 'TAG': tag, 'ZIP': zip_name, 'HF_REPO': repo,
        'SHA256': f'`{zip_sha}`' if zip_sha else f'the value for `{zip_name}` in [SHA256SUMS.txt]({gh}/releases/download/{tag}/SHA256SUMS.txt)',
        'DOWNLOAD_URL': f'{gh}/releases/download/{tag}/{zip_name}', 'RELEASE_URL': f'{gh}/releases/tag/{tag}',
        'SUMS_URL': f'{gh}/releases/download/{tag}/SHA256SUMS.txt', 'LATEST_URL': cfg.get('downloadUrl') or f'{gh}/releases/latest',
        'REPO_URL': gh, 'SPACE_URL': cfg.get('spaceUrl', ''), 'WEBSITE': rel.get('website', 'https://speedbrain.ai'),
        'VIDEO_URL': f'[Watch on YouTube]({cfg["videoUrl"]})' if cfg.get('videoUrl') else 'coming soon on YouTube',
    }
    for k, v in rep.items():
        tpl = tpl.replace('{{' + k + '}}', v)
    return tpl


def main() -> int:
    rel = json.loads((ROOT / 'build' / 'release.json').read_text(encoding='utf-8'))
    cfg_file = ROOT / 'web' / 'demo.config.json'
    cfg = json.loads(cfg_file.read_text(encoding='utf-8')) if cfg_file.exists() else {}
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--repo', default='speed-brain-ai/BreachLab', help='Hugging Face repository (owner/name)')
    ap.add_argument('--repo-type', default='model', choices=['model', 'dataset'])
    ap.add_argument('--tag', help='release tag, for example v2.7.1 (default: v<version> from build/release.json)')
    src = ap.add_mutually_exclusive_group()
    src.add_argument('--assets', help='folder with SHA256SUMS.txt of the GitHub release')
    src.add_argument('--from-github', metavar='TAG', help='read SHA256SUMS.txt of release TAG with the GitHub CLI')
    ap.add_argument('--private', action='store_true', help='create the repository as private (first upload only)')
    ap.add_argument('--yes', action='store_true', help='do not ask before uploading')
    a = ap.parse_args()

    tag = a.from_github or a.tag or f"v{rel['version']}"
    version = tag.lstrip('v')
    zip_name = f"{rel['productName'].strip().replace(' ', '-')}-{version}-win-x64.zip"
    work = Path(tempfile.mkdtemp(prefix='breachlab-hf-'))
    try:
        folder = None
        if a.assets:
            folder = Path(a.assets)
        elif a.from_github:
            if not shutil.which('gh'):
                sys.exit('The GitHub CLI "gh" is not installed (https://cli.github.com).')
            subprocess.run(['gh', 'release', 'download', tag, '--dir', str(work), '--pattern', 'SHA256SUMS.txt'], cwd=ROOT, check=True)
            folder = work
        sums = read_sums(folder) if folder else {}
        if folder and zip_name not in sums:
            sys.exit(f'{zip_name} is not listed in {folder / "SHA256SUMS.txt"}. Does the GitHub release {tag} exist and is it complete?')
        digest = sums.get(zip_name, '')
        card = model_card(rel, tag, zip_name, digest, cfg, a.repo)
        print(f'Model card for {tag}: download {zip_name} from GitHub' + (f', sha256 {digest}' if digest else ' (checksum linked, not inlined)'))
        if not a.yes and input(f'Update {a.repo} on Hugging Face? [y/N] ').strip().lower() not in ('y', 'yes', 'j', 'ja'):
            print('Cancelled.')
            return 1

        from huggingface_hub import CommitOperationAdd, HfApi
        api = HfApi()
        me = api.whoami()
        owner = a.repo.split('/')[0]
        spaces = [me.get('name')] + [o.get('name') for o in me.get('orgs', [])]
        print(f"Signed in as {me.get('name')} (organisations: {', '.join(spaces[1:]) or 'none'})")
        if owner not in spaces:
            sys.exit(f'This token cannot write to "{owner}". Sign in as {owner} (hf auth login with a write token of that account).')
        api.create_repo(a.repo, repo_type=a.repo_type, private=a.private, exist_ok=True)

        ops = [CommitOperationAdd(path_in_repo='README.md', path_or_fileobj=card.encode('utf-8'))]
        media = ROOT / 'huggingface' / 'media'
        if media.is_dir():  # pictures used by the model card
            ops += [CommitOperationAdd(path_in_repo=f'media/{p.name}', path_or_fileobj=str(p)) for p in sorted(media.iterdir()) if p.is_file()]
        info = api.create_commit(a.repo, operations=ops, repo_type=a.repo_type, commit_message=f'{rel["productName"]} {tag}',
                                 commit_description=f'Model card for {tag}; the client is downloaded from {rel.get("repository", "GitHub")}/releases/tag/{tag}')
        old = [f.rfilename for f in api.model_info(a.repo, files_metadata=False).siblings or [] if f.rfilename.startswith('releases/')] \
            if a.repo_type == 'model' else []
        if old:
            print(f'Note: {len(old)} old release file(s) are still in the repository. Remove them with: python scripts/hf_setup.py remove-binaries')
        try:
            api.create_tag(a.repo, tag=tag, repo_type=a.repo_type, revision=info.oid, tag_message=f'{rel["productName"]} {tag}')
        except Exception as e:  # the tag may exist from an earlier run
            print(f'Tag {tag} not created: {e}')
        print(f'Updated https://huggingface.co/{a.repo}')
        return 0
    finally:
        shutil.rmtree(work, ignore_errors=True)


if __name__ == '__main__':
    sys.exit(main())
