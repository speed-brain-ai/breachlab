# Releasing BreachLab

GitHub is the only download source of the Windows client. A version tag builds the client on GitHub; publishing the release updates the Hugging Face model card (download link and SHA-256, no binaries) and deploys the web demo Space.

```
every push ──► test.yml (syntax, UI test, web demo test, Electron smoke test)

build/release.json ──► release.ps1 ──► tag v<version> ──► release.yml
                                                            ├─► test.yml (must pass)
                                                            ├─► build on Windows (signed if Artifact Signing is set up)
                                                            ├─► VirusTotal scan of the exe (if VT_API_KEY is set)
                                                            └─► DRAFT release: exe, zip, SHA256SUMS.txt, scan result in the notes
                                         you test, press "Publish release"
                                                            └─► publish.yml (GitHub, Linux runner)
                                                                  ├─► Hugging Face model card speed-brain-ai/BreachLab
                                                                  └─► web demo Space speed-brain-ai/breachlab-demo
```

## One-time setup

1. **Workflow files.** `.github/workflows/test.yml`, `release.yml` and `publish.yml` must be in the repository before the tag: the tag starts the workflows that are in the tagged commit.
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
6. Optional: **VirusTotal** (see below) and **code signing** (see below).

## VirusTotal scan (optional)

1. Create a free account on virustotal.com, open your profile → *API key*, copy the key.
2. GitHub → Settings → Secrets and variables → Actions → *New repository secret* → `VT_API_KEY`.

From the next tag on, `release.yml` uploads the portable exe (files VirusTotal already knows are only looked up), waits up to 15 minutes for the result and adds a *VirusTotal* section to the release notes with the detection count and the report link. Findings do not stop the release; unsigned Electron apps get false positives now and then, so read the report before publishing. Uploaded files are shared with VirusTotal's partners, which is fine for this open-source client. The free API allows 4 requests per minute and must not be used for commercial products.

## Code signing with Azure Artifact Signing (optional)

Signed exes remove the "unknown publisher" warning of SmartScreen over time. Artifact Signing (formerly Trusted Signing) issues public-trust certificates to organizations in the USA, Canada, the EU and the UK, and to individual developers in the USA and Canada only; check the current rules before you start. The Basic plan costs about USD 9.99 per month.

1. Azure portal: register the resource provider `Microsoft.CodeSigning`, create an **Artifact Signing account** (for example region West Europe; its endpoint is `https://weu.codesigning.azure.net/`).
2. Give yourself the role *Artifact Signing Identity Verifier*, then create an **identity validation** (Public Trust) for the organization and wait for approval.
3. Create a **certificate profile** of type Public Trust with that identity.
4. Microsoft Entra ID → **App registrations** → New registration (for example `breachlab-signing`) → *Certificates & secrets* → new client secret.
5. On the certificate profile (or the account): *Access control (IAM)* → role **Artifact Signing Certificate Profile Signer** → the app registration.
6. GitHub → Settings → Secrets and variables → Actions:
   - Secrets `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET` (from the app registration).
   - Variables `AZURE_SIGN_ENDPOINT`, `AZURE_SIGN_ACCOUNT`, `AZURE_SIGN_PROFILE`, `AZURE_SIGN_PUBLISHER` (publisher = the CN of the certificate, as shown on the certificate profile).

`scripts/enable-signing.js` turns signing on in the CI build only when all seven values exist; if only some exist the release fails instead of shipping an unsigned build by accident. electron-builder signs the app and the portable exe, and the workflow checks both signatures. Without the values the build stays unsigned and the release notes say so.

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
| Workflow **test** failed | Open the run: each check prints `OK` or `FAIL` with details. Fix it, commit, push; for a release raise the version and tag again. |
| Release: *Code signing is only partly set up* | Some of the seven signing values are missing; add them or remove all of them. |
| Release: *An exe is not validly signed* | Check the role assignment of the app registration and that `AZURE_SIGN_PUBLISHER` matches the certificate. |
| A file on Hugging Face shows *unsafe* | `py scripts/hf_scan_status.py` shows every scanner's verdict. |
