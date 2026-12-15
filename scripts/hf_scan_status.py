#!/usr/bin/env python3
"""Show the Hugging Face security scan results for every file of a repository.

Hugging Face runs several scanners on each file (Cisco/ClamAV, Protect AI, JFrog, VirusTotal hash
lookup, pickle import scan). The web page often shows only "unsafe"; the API has each scanner's
verdict, message and report link. This script prints them.

    python scripts/hf_scan_status.py                                  # speed-brain-ai/BreachLab
    python scripts/hf_scan_status.py --path releases/v2.7.0
    python scripts/hf_scan_status.py --repo speed-brain-ai/breachlab-demo --type space

Uses the login from `hf auth login` (needed for private repositories). Exit code 1 if a file is unsafe.
"""
import argparse
import sys
from urllib.parse import quote

from huggingface_hub import HfApi
from huggingface_hub.utils import build_hf_headers, get_session, hf_raise_for_status

NAMES = {
    'avScan': 'Cisco / ClamAV',
    'protectAiScan': 'Protect AI',
    'jFrogScan': 'JFrog',
    'virusTotalScan': 'VirusTotal',
    'pickleImportScan': 'Pickle imports',
}


def get_json(url, params=None):
    r = get_session().get(url, headers=build_hf_headers(), params=params)
    hf_raise_for_status(r)
    return r.json()


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--repo', default='speed-brain-ai/BreachLab')
    ap.add_argument('--type', default='model', choices=['model', 'dataset', 'space'])
    ap.add_argument('--path', default='', help='folder inside the repository, e.g. releases/v2.7.0')
    ap.add_argument('--revision', default='main')
    a = ap.parse_args()

    base = f'{HfApi().endpoint}/api/{a.type}s/{a.repo}'
    path = '/' + quote(a.path.strip('/')) if a.path.strip('/') else ''
    repo = get_json(base, {'securityStatus': 'true'})
    rs = repo.get('securityRepoStatus') or {}
    print(f'{a.repo} ({a.type}, {"private" if repo.get("private") else "public"})')
    print(f'  scans done: {rs.get("scansDone")}  files with issues: {rs.get("filesWithIssues") or "none"}')

    entries = get_json(f'{base}/tree/{quote(a.revision, safe="")}{path}', {'recursive': 'true', 'expand': 'true'})
    unsafe = 0
    for e in entries:
        if e.get('type') != 'file':
            continue
        sec = e.get('securityFileStatus') or {}
        status = sec.get('status', 'not scanned yet')
        unsafe += status == 'unsafe'
        print(f'\n{e["path"]}  ({e.get("size", 0) / 1e6:.1f} MB)  -> {status}')
        for key, val in sec.items():
            if key == 'status' or not isinstance(val, dict):
                continue
            name = NAMES.get(key, key)
            msg = val.get('message') or ''
            if key == 'avScan' and val.get('virusNames'):
                msg = (msg + ' ' if msg else '') + 'virus names: ' + ', '.join(val['virusNames'])
            print(f'  {name:15} {val.get("status", "?"):10} {msg}')
            if val.get('reportLink') and val.get('status') not in ('safe', None):
                print(f'  {"":15} report: {val["reportLink"]}')
    print(f'\n{unsafe} unsafe file(s).')
    return 1 if unsafe else 0


if __name__ == '__main__':
    sys.exit(main())
