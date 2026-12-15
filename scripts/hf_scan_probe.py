#!/usr/bin/env python3
"""Find out whether the Hugging Face ClamAV scan flags files only because they are too big to scan.

ClamAV stops unpacking an archive after 400 MB of content. With the option --alert-exceeds-max it
then reports "Heuristics.Limits.Exceeded.*" as an infection. The BreachLab zip unpacks to about
860 MB (zip -> portable exe -> app), so this heuristic would flag it although nothing was found.

This script uploads a harmless test file that triggers exactly this heuristic and nothing else:
a 0.5 MB zip with five files of zeros (5 x 90 MB unpacked). Then it waits for the scan.

    python scripts/hf_scan_probe.py               # upload to speed-brain-ai/breachlab-scan-probe (private) and wait
    python scripts/hf_scan_probe.py --cleanup     # afterwards: delete the test repository

Result "unsafe"  -> Hugging Face alerts on size limits; the BreachLab finding is most likely the same false positive.
Result "safe"    -> size limits are not reported; the BreachLab finding is a real signature match.
"""
import argparse
import io
import sys
import time
import zipfile

from huggingface_hub import HfApi
from huggingface_hub.utils import build_hf_headers, get_session, hf_raise_for_status

MB = 1024 * 1024
WAITING = (None, '', 'unscanned', 'queued', 'pending', 'scanning', 'running')


def probe_zip():
    buf = io.BytesIO()
    chunk = bytes(MB)
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for i in range(1, 6):
            with z.open(f'zeros-{i}.bin', 'w') as f:
                for _ in range(90):
                    f.write(chunk)
        z.writestr('README.txt', 'Harmless test file: five files of zeros. It checks whether the Hub '
                                 'malware scan reports archives that exceed the ClamAV size limits.\n')
    return buf.getvalue()


def av_status(api, repo, path):
    url = f'{api.endpoint}/api/models/{repo}/tree/main?expand=true'
    r = get_session().get(url, headers=build_hf_headers())
    hf_raise_for_status(r)
    for e in r.json():
        if e.get('path') == path:
            return (e.get('securityFileStatus') or {}).get('avScan') or {}
    return {}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--repo', default='speed-brain-ai/breachlab-scan-probe')
    ap.add_argument('--wait', type=int, default=20, help='minutes to wait for the scan (default 20)')
    ap.add_argument('--cleanup', action='store_true', help='delete the test repository and exit')
    a = ap.parse_args()
    api = HfApi()
    me = api.whoami()
    owner = a.repo.split('/')[0]
    if owner != me['name'] and owner not in [o['name'] for o in me.get('orgs', [])]:
        sys.exit(f'Signed in as {me["name"]}, who cannot write to {owner}. Run: hf auth login')

    if a.cleanup:
        api.delete_repo(a.repo, repo_type='model', missing_ok=True)
        print(f'Deleted {a.repo}.')
        return 0

    data = probe_zip()
    print(f'Test zip: {len(data) / MB:.2f} MB, unpacks to 450 MB of zeros.')
    api.create_repo(a.repo, repo_type='model', private=True, exist_ok=True)
    name = f'probe-{int(time.time())}.zip'
    api.upload_file(path_or_fileobj=data, path_in_repo=name, repo_id=a.repo, commit_message='Scan probe')
    print(f'Uploaded {a.repo}/{name}. Waiting for the scan (usually a few minutes) ...')

    end = time.time() + a.wait * 60
    av = {}
    while time.time() < end:
        time.sleep(20)
        av = av_status(api, a.repo, name)
        if av.get('status') not in WAITING:
            break
        print('  ...', av.get('status') or 'not scanned yet')
    print(f'\nClamAV result: {av.get("status")}  {av.get("message", "")}  (engine {av.get("version", "?")})')
    if av.get('status') == 'unsafe':
        print('=> Hugging Face reports archives that exceed the scan limits. The BreachLab finding is most likely this false positive.')
    elif av.get('status') == 'safe':
        print('=> Size limits are not reported. The BreachLab finding is a real signature match: check the exe on virustotal.com.')
    else:
        print('=> No result yet. Check again later: python scripts/hf_scan_status.py --repo ' + a.repo)
    print(f'Remove the test repository afterwards: python scripts/hf_scan_probe.py --cleanup')
    return 0


if __name__ == '__main__':
    sys.exit(main())
