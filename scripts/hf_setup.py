"""One-time Hugging Face setup for BreachLab, and switching it public later.

    python scripts/hf_setup.py collection        # Collection "BreachLab by speedbrain.ai": download repo, model, web demo
    python scripts/hf_setup.py public            # make the download repo and the Space public
    python scripts/hf_setup.py private           # back to private
    python scripts/hf_setup.py remove-binaries   # delete old release zips (releases/) incl. history and tags

Defaults: speed-brain-ai/BreachLab (model card; the client itself is on GitHub Releases), speed-brain-ai/bge-m3-onnx (search model),
speed-brain-ai/breachlab-demo (Space). Change them with --repo, --model, --space.
"""
import argparse, sys


def remove_binaries(api, repo: str, yes: bool) -> int:
    """Delete releases/ (old zips) from the repository, squash the history of main and delete the
    version tags, so no revision of the repository contains a binary any more."""
    from huggingface_hub import CommitOperationDelete
    files = [f.rfilename for f in api.model_info(repo).siblings or []]
    old = [f for f in files if f.startswith('releases/')]
    tags = [t.name for t in api.list_repo_refs(repo).tags]
    print(f'{repo}: {len(old)} file(s) in releases/, tags: {", ".join(tags) or "none"}')
    for f in old:
        print(f'  {f}')
    print('This deletes these files, rewrites the history of main into one commit (old revisions are gone)'
          ' and deletes the tags listed above. It cannot be undone. The next hf_publish.py run sets the tag again.')
    if not yes and input(f'Type the repository name ({repo}) to continue: ').strip() != repo:
        print('Cancelled.')
        return 1
    if old:
        api.create_commit(repo, operations=[CommitOperationDelete(path_in_repo='releases/', is_folder=True)],
                          commit_message='Remove release binaries; the client is downloaded from GitHub Releases')
    api.super_squash_history(repo, branch='main', commit_message='BreachLab model card (client on GitHub Releases)')
    for t in tags:
        api.delete_tag(repo, tag=t)
        print(f'deleted tag {t}')
    print(f'Done: https://huggingface.co/{repo}/tree/main')
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('action', choices=['collection', 'public', 'private', 'remove-binaries'])
    ap.add_argument('--yes', action='store_true', help='do not ask before deleting')
    ap.add_argument('--repo', default='speed-brain-ai/BreachLab')
    ap.add_argument('--model', default='speed-brain-ai/bge-m3-onnx')
    ap.add_argument('--space', default='speed-brain-ai/breachlab-demo')
    a = ap.parse_args()
    from huggingface_hub import HfApi
    api = HfApi()
    print(f"Signed in as {api.whoami().get('name')}")
    owner = a.repo.split('/')[0]
    if a.action in ('public', 'private'):
        private = a.action == 'private'
        for rid, rtype in ((a.repo, 'model'), (a.space, 'space')):
            try:
                api.update_repo_settings(rid, private=private, repo_type=rtype)
                print(f'{rtype} {rid}: {"private" if private else "public"}')
            except Exception as e:
                print(f'{rtype} {rid}: not changed ({e})')
        if not private:
            print('Note: files marked unsafe by the malware scan are visible to everyone. Check the "Files" tab first.')
        return 0
    if a.action == 'remove-binaries':
        return remove_binaries(api, a.repo, a.yes)
    col = api.create_collection(title='BreachLab by speedbrain.ai', namespace=owner, exists_ok=True,
                                description='Design, attack-simulate and present Azure AI architectures: Windows client, web demo and search model.')
    for rid, rtype, note in ((a.repo, 'model', 'Model card: download links (GitHub Releases), features, citation'),
                             (a.space, 'space', 'Web demo: the simulations in your browser'),
                             (a.model, 'model', 'BGE-M3 (ONNX int8) for the multilingual semantic search')):
        try:
            api.add_collection_item(col.slug, item_id=rid, item_type=rtype, note=note, exists_ok=True)
            print(f'added {rtype} {rid}')
        except Exception as e:
            print(f'{rtype} {rid}: not added ({e})')
    print(f'Collection: https://huggingface.co/collections/{col.slug}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
