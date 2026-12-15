"""Upload a tested BreachLab release to Hugging Face.

Zips dist/<Name>-<version>-portable.exe together with LICENSE, NOTICE and
THIRD_PARTY_LICENSES.md, writes a SHA-256 checksum and uploads both to
<repo>/releases/v<version>/. The Hugging Face commit gets the tag v<version>.

Run it only after the version has passed your final test.

    pip install -U huggingface_hub
    hf auth login                     # or set HF_TOKEN
    python scripts/hf_publish.py      # version from build/release.json
    python scripts/hf_publish.py --repo John-creative/BreachLab --private
"""
import argparse, hashlib, json, subprocess, sys, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with p.open('rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def main() -> int:
    rel = json.loads((ROOT / 'build' / 'release.json').read_text(encoding='utf-8'))
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--version', default=rel['version'])
    ap.add_argument('--repo', default='John-creative/BreachLab', help='Hugging Face repository (owner/name)')
    ap.add_argument('--repo-type', default='model', choices=['model', 'dataset'])
    ap.add_argument('--private', action='store_true', help='create the repository as private (first upload only)')
    ap.add_argument('--yes', action='store_true', help='skip the "final test passed?" question')
    a = ap.parse_args()

    name = rel['productName'].strip().replace(' ', '-')
    exe = ROOT / 'dist' / f'{name}-{a.version}-portable.exe'
    if not exe.exists():
        sys.exit(f'Not found: {exe}. Build it first (npm run dist).')
    tag = f'v{a.version}'
    if subprocess.run(['git', 'rev-parse', '-q', '--verify', f'refs/tags/{tag}'], cwd=ROOT, capture_output=True).returncode != 0:
        print(f'Warning: there is no Git tag {tag} yet. Run scripts/release.ps1 first, so code and upload match.')
    if not a.yes and input(f'Has {name} {a.version} passed your final test? Upload it to {a.repo}? [y/N] ').strip().lower() not in ('y', 'yes', 'j', 'ja'):
        print('Cancelled.')
        return 1

    zpath = ROOT / 'dist' / f'{name}-{a.version}-win-x64.zip'
    with zipfile.ZipFile(zpath, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        z.write(exe, exe.name)
        for extra in ('LICENSE', 'NOTICE', 'THIRD_PARTY_LICENSES.md'):
            if (ROOT / extra).exists():
                z.write(ROOT / extra, extra)
    digest = sha256(zpath)
    (zpath.parent / (zpath.name + '.sha256')).write_text(f'{digest}  {zpath.name}\n', encoding='ascii')
    print(f'{zpath.name}: {zpath.stat().st_size / 1e6:.1f} MB, sha256 {digest}')

    from huggingface_hub import HfApi
    api = HfApi()
    api.create_repo(a.repo, repo_type=a.repo_type, private=a.private, exist_ok=True)
    readme = f"""---
license: apache-2.0
tags:
- azure
- architecture
- simulation
- electron
---

# {rel['productName']}

Windows desktop app by [speedbrain]({rel.get('website', 'https://speedbrain.ai')}) to design, simulate and present
Azure AI architectures, from the company campus to the cloud. Source: {rel.get('repository', '')}

Releases are in `releases/v<version>/`: a zip with the portable exe, LICENSE, NOTICE and
THIRD_PARTY_LICENSES.md, plus a SHA-256 checksum. BreachLab is licensed under the Apache License 2.0;
third-party components and models keep their own licenses (see NOTICE).
"""
    try:
        api.hf_hub_download(a.repo, 'README.md', repo_type=a.repo_type)
    except Exception:
        api.upload_file(path_or_fileobj=readme.encode('utf-8'), path_in_repo='README.md', repo_id=a.repo, repo_type=a.repo_type, commit_message='Add model card')
    folder = f'releases/{tag}'
    api.upload_file(path_or_fileobj=str(zpath), path_in_repo=f'{folder}/{zpath.name}', repo_id=a.repo, repo_type=a.repo_type, commit_message=f'{name} {a.version}')
    info = api.upload_file(path_or_fileobj=f'{digest}  {zpath.name}\n'.encode('ascii'), path_in_repo=f'{folder}/{zpath.name}.sha256', repo_id=a.repo, repo_type=a.repo_type, commit_message=f'{name} {a.version} checksum')
    try:
        api.create_tag(a.repo, tag=tag, repo_type=a.repo_type, tag_message=f'{name} {a.version}')
    except Exception as e:  # the tag may exist from an earlier upload
        print(f'Tag {tag} not created: {e}')
    print(f'Uploaded to https://huggingface.co/{a.repo}/tree/main/{folder}')
    print(info)
    return 0


if __name__ == '__main__':
    sys.exit(main())
