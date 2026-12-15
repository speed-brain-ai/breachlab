# Releasing BreachLab

GitHub is the only download source of the Windows client. A version tag builds the client on GitHub; publishing the release updates the Hugging Face model card (download link and SHA-256, no binaries) and deploys the web demo Space.

```
build/release.json ──► release.ps1 ──► tag v<version> ──► release.yml (GitHub, Windows runner)
                                                            └─► DRAFT release: exe, zip, SHA256SUMS.txt
                                         you test, press "Publish release"
                                                            └─► publish.yml (GitHub, Linux runner)
                                                                  ├─► Hugging Face model card speed-brain-ai/BreachLab
                                                                  └─► web demo Space speed-brain-ai/breachlab-demo
```

## One-time setup

1. **Workflow files.** `.github/workflows/release.yml` (replace) and `.github/workflows/publish.yml` (new) must be in the repository before the first tag: the tag starts the workflow that is in the tagged commit.
2. **GitHub repository `speed-brain-ai/breachlab` is public.** Download links on Hugging Face, in the web demo and in the video point to its releases; for a private repository they only work for you.
3. **Hugging Face token as a GitHub secret.**
   - huggingface.co, signed in as `speed-brain-ai` → Settings → Access Tokens → *Create new token* → type **Write** → copy it.
   - github.com/speed-brain-ai/breachlab → Settings → Secrets and variables → Actions → *New repository secret* → name `HF_TOKEN`, paste the token.
   - Optional variables on the same page (tab *Variables*): `HF_REPO` (default `speed-brain-ai/BreachLab`), `HF_SPACE` (default `speed-brain-ai/breachlab-demo`, `off` skips the Space).
4. **Remove the old zip from Hugging Face** (it was marked unsafe by the ClamAV scan):
   ```
   py scripts/hf_setup.py remove-binaries
   ```
   It lists the files and tags, asks you to type the repository name, deletes `releases/`, squashes the history of `main` and deletes the old tags.
5. Optional, if not done yet: copy the search model with `py scripts/hf_mirror_bge.py`.

## Every release

1. **Version and notes** in `build/release.json` (`version`, `releaseDate`, `releaseNotes`).
2. **Test locally:** `npm start`. Optional: `npm run dist` and start `dist\BreachLab-<version>-portable.exe`.
3. **Commit, tag, push:**
   ```
   .\scripts\release.ps1
   ```
   It refuses if the tag already exists, updates `package.json`, `CITATION.cff` and `THIRD_PARTY_LICENSES.md`, commits all changes, creates the tag `v<version>` with the release notes and pushes branch and tag.
4. **Watch the build:** github.com/speed-brain-ai/breachlab → *Actions* → workflow **release**. When it is green, *Releases* shows the draft **BreachLab &lt;version&gt;** with `BreachLab-<version>-portable.exe`, `BreachLab-<version>-win-x64.zip` and `SHA256SUMS.txt`.
5. **Final test:** download the exe from the draft and start it (SmartScreen: *More info → Run anyway*).
6. **Publish:** open the draft → *Edit* → keep *Set as the latest release* → **Publish release**.
7. **Hugging Face and web demo:** *Actions* → workflow **publish** runs by itself. It reads `SHA256SUMS.txt` of the release, updates the model card of `speed-brain-ai/BreachLab` (download link, SHA-256, tag `v<version>`) and deploys the web demo. A new Space is created as private.
8. **Check:**
   - huggingface.co/speed-brain-ai/BreachLab: version and download link point to the new GitHub release.
   - huggingface.co/spaces/speed-brain-ai/breachlab-demo: status *Running*, version in About.
   - The download link of the model card starts the download of the zip.

## Going public (once)

```
py scripts/hf_setup.py public        # model card repository and Space public
py scripts/hf_setup.py collection    # collection "BreachLab by speedbrain.ai"
```

Video: upload `build/video/BreachLab-<version>-demo.mp4` to YouTube (title, description and chapters in `build/video/youtube.txt`), then `node scripts/set-video.js <YouTube link>`. The next release carries the link to Hugging Face; to update it right away:

```
py scripts/hf_publish.py --from-github v<version>
node scripts/build-space.js
py scripts/hf_space_deploy.py
```

## When something fails

| Symptom | Fix |
| --- | --- |
| `release.ps1`: *The tag v… already exists* | Raise the version in `build/release.json`. |
| `git push` rejected for `.github/workflows/*` (*workflow scope*) | Your Git credentials may not change workflows. Sign in again (Git Credential Manager) or use a token with the `workflow` scope. |
| Workflow **release**: *Tag … does not match version …* | Tag and `build/release.json` differ; fix the version, delete the tag (`git tag -d v…`, `git push origin :refs/tags/v…`) and run `release.ps1` again. |
| Workflow **release**: *Resource not accessible by integration* | Settings → Actions → General → Workflow permissions → *Read and write permissions*. |
| Workflow **publish**: *Add the secret HF_TOKEN* or 401/403 | Secret missing or the token is read-only or of another account. |
| Workflow **publish** failed for another reason | *Actions* → **publish** → *Run workflow* → enter the tag. No new build is needed. |
| A file on Hugging Face shows *unsafe* | `py scripts/hf_scan_status.py` shows every scanner's verdict. |
