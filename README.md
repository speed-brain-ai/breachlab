<p align="center">
  <img src="docs/images/breachlab-banner.png" alt="BreachLab" width="100%">
</p>

# BreachLab

**Design it, break it, fix it, before it is real.** BreachLab is a Windows desktop app (Electron) by [speedbrain](https://speedbrain.ai) for designing, simulating and presenting Azure AI solutions, including hybrid connections to the company campus. Forget a firewall, leave storage public or skip MFA, and watch the breach happen. It is built for fast learning, workshops and live demos.

<p align="center">
  <img src="docs/images/breachlab-screenshot.png" alt="BreachLab: a hybrid RAG chatbot on the map, the AI judge's verdict in the AI desk and the findings with Replay attack and Fix it" width="100%">
</p>
<p align="center"><sub>The AI judge fails a hybrid RAG design: campus users reach Cosmos DB over ExpressRoute past the app, the AI gateway and the firewall. Every finding can be replayed as an attack or fixed with one click.</sub></p>

## Download, web demo and video

| | |
| --- | --- |
| ⬇ **Windows client** | [GitHub Releases](https://github.com/speed-brain-ai/breachlab/releases/latest): portable `BreachLab-<version>-win-x64.zip` with `SHA256SUMS.txt` |
| 🤗 **Hugging Face** | [speed-brain-ai/BreachLab](https://huggingface.co/speed-brain-ai/BreachLab): model card with links, the search model and the web demo |
| ▶ **Web demo** | [Hugging Face Space](https://huggingface.co/spaces/speed-brain-ai/breachlab-demo): the simulations in your browser, no install |
| 🎬 **Video** | Two minutes, all features (below) |

<!-- video -->
<p align="center"><a href="https://www.youtube.com/watch?v=TWJRpbCNwjA"><img src="docs/images/breachlab-video-poster.png" alt="BreachLab in two minutes" width="100%"></a></p>
<p align="center"><b><a href="https://www.youtube.com/watch?v=TWJRpbCNwjA">▶ Watch BreachLab in two minutes</a></b></p>
<!-- /video -->

Unzip and start `BreachLab-<version>-portable.exe`; nothing is installed. Check the download with `Get-FileHash .\BreachLab-<version>-win-x64.zip` against `SHA256SUMS.txt`. The exe is not code-signed, so on the first start Windows SmartScreen shows "Windows protected your PC": click **More info → Run anyway**, or tick **Unblock** in the zip's properties before unzipping. Prefer not to? [Build it yourself](#run-and-build) from the source.

Every project has three levels, linked by drill-down clicks:

| Level | What you see | Drill down |
| --- | --- | --- |
| **Architecture** | arc42 document: goals, KPIs, stakeholder grid (power/interest), constraints, system context, building blocks, runtime, deployment, ADRs, quality, risks, glossary | Click a building block → logical map, focused on that area |
| **Logical** | Interactive map: drag and drop 80+ Azure and hybrid services, connections, a bottom-up layered view with the five pillars (cost, governance, security, EU data protection, people/DevOps) | Double-click a component → technical sheet |
| **Technical** | One sheet per service: how it works, how it is built, configuration in this design, security, cost drivers, connections, a Bicep snippet and a Microsoft Learn link | ↑ back to the logical map or the architecture block |

Press `M` (or the layers button) to switch the **level map** on and off. It shows the three levels as planes, your current position and the focused component.

## Large screens (4K)

* **UI zoom**: Ctrl + mouse wheel, Ctrl + / Ctrl − / Ctrl 0 or Settings → Display. The level is remembered; on first start the app picks a zoom from the screen size.
* **Mouse wheel on the map**: zooms at the cursor (15 %–400 %); Shift + wheel pans sideways.
* **Dynamic labels**: names wrap onto two lines instead of being cut off; from 130 % zoom the service type appears under each icon.
* **Wider text**: drag the edges of the left and right panels (double-click resets); documents use up to 1,600 px.

## AI desk and handbook

One place for every AI question: **Ask AI** in the top bar, `Ctrl+J`, or the **AI** chip in the status bar.

* **Reception**: the desk sees where you are (architecture, logical or technical level, the selected component, the last simulation) and opens with the fitting question and suggestions. When you describe your problem, it hands you to the specialist whose system context fits; a line shows who answers and why, and **Not right?** sends the question to another specialist. The selector in the header fixes one specialist by hand.
* **Specialists**:
  * **App guide**: how BreachLab works (handbook RAG: keyword ranking plus BGE-M3 embeddings when semantic search is on), explains your map, works out use cases and builds them on the map as a plan you apply step by step (every step can be undone).
  * **Project agent**: purpose, users, data, goals, measurable KPIs, stakeholders, constraints; the changes appear as a draft card you review before anything is applied.
  * **Architecture consultant**: application, model hosting, network security, data and GDPR, cost, with recommendations and actions.
  * **Simulation judge**: validates the map; without a model it runs the local rule engine.
* Routing runs locally first (keywords in English and German plus where you are); only unclear questions go to a small LLM router.
* Needs an AI provider (Settings → AI): an API key for Anthropic or OpenAI, or a model deployment in your own Azure subscription (Azure OpenAI with your Entra ID sign-in, no key stored; set it up in *Deploy → Check Azure connection…*). Without one, the desk answers from the handbook and built-in playbooks.
* Right-click a component → **Ask the agent about it**.
* **Handbook** (`F1`, Help → Handbook): user manual with search; it is also part of `Ctrl+K`. Source: `src/manual/handbook.md` (turned into `handbook.js` by `npm start` / `npm run dist`).

## Settings: appearance, language, AI status

* **Themes**: *Dark · Business* (default), *Light*, *Light · high transparency* (translucent panels) and *Presentation · Live* (high contrast, larger text for projectors). The cards preview live; Cancel restores the previous look.
* **Fonts**: IBM Plex Sans (default), Inter, Source Sans 3, Atkinson Hyperlegible, Segoe UI or the system font; headings in Literata or the text font. All fonts ship with the app (SIL Open Font License).
* **Language**: English and German (Polish, Ukrainian and Chinese are planned). The window reloads to switch; open tabs stay. In this version generated documents (arc42, technical sheets, exports), the handbook, security findings and simulation steps stay in English. The German dictionary is `src/i18n/de.js` (English text as key).
* **AI status**: a card at the top of Settings → AI shows provider, model, how the key is stored (encrypted, or Entra ID without a key) and the last test. **Test connection** shows the result right there (answer time or the error with a hint). The **AI** chip in the status bar shows the same state on every screen.
* **Splash window** while the app starts.

## Map editing: select, organize

* **Select several**: drag a frame on empty space or a container body, `Ctrl+A` for everything, `Ctrl`/`Shift` + click to add or remove one. Drag any selected object to move the group, arrow keys nudge it, `Del` deletes it in one undo step. **Space + drag** or the middle mouse button pans.
* **Organize view** (`O`, the **⇶ Organize** button, View menu, or "organize the map" in the AI desk): sorts the components into a logical left-to-right flow (users → campus → edge → application → AI → private endpoints → data), identity above, operations, governance and DevOps below. Containers are kept and resized to their content; the order inside each column is chosen to reduce crossings (`src/organize.js`). With an AI provider the agent assigns the stage of every component, custom boxes included, and describes the flow; without one the catalog rules decide. The result reports crossings before and after; `Ctrl+Z` restores the previous layout.
* **Technical workflow**: the Technical level opens with the request flow of a use case as technical steps (key settings, connection type, identity and secrets, logging); **Components** shows the cards as before.
* **Required arc42 chapters**: each project marks the chapters it must fill; the architecture view shows which are complete and what is missing, the repository arc42 document lists them.

## Layers: ArchiMate or C4 above the Azure map

The logical map shows network, identity and services. Each project can stack business and application layers on top of it (new-project dialog or **Project** tab):

* **ArchiMate 3.2**: Strategy & Motivation → Business → Application → the map as **Technology**. **C4 model**: Context → Containers → Components → Code → the map as **Deployment**.
* Every layer has its own canvas and a **palette filtered to that layer**: only its notation symbols can be dragged in.
* **Drill down top-down**: right-click an element (*Drill down → / Drill up →*) or `Alt+↓` / `Alt+↑`. The layer below shows only what belongs to the element; new elements are linked to it automatically. Application components and containers link to the Azure resources they run on, so a right-click on a resource drills back up.
* **Layer demos** (*Templates › Layer demos*): the hybrid RAG chatbot with every ArchiMate and C4 layer filled in, including a few planted gaps for the layer check.
* **Code level from a repository** (C4 › Code › *Import from repository…*): Python and JavaScript / TypeScript from a local folder or a Git URL (shallow clone) become packages, modules, classes and functions with imports, base classes and line-exact GitHub/GitLab links; re-import keeps positions and component assignments (`codescan.js`, `code:scan` in `main.js`, `mergeCode` in `src/layernotation.js`).
* **Same editing on every layer** as on the map: selection frame, group move, `Ctrl+A`, pan and zoom, **⇶ Arrange**.
* **3D view** (`3`): all layers as stacked planes down to the Azure map, with every relationship and cross-layer link; a legend explains the line styles, right-click shows an element's properties, and simulations list their steps as numbered cards with clickable elements. **Simulations through the layers**: a request starts in the visible layer, runs down to Azure and comes back up (calls without a network path stop with ✕); a breach runs along an attack path (or *what if this resource is compromised?*) and its impact rises up to the business layer.
* **Second window** for a second screen (⧉ or *View › Second window (layers)*): any layer, edited live; selecting in one window highlights the linked elements in the other.
* **Missing connections**: a live layer check (unsupported processes, components that run on nothing, containers without a system, relationships missing one level up, and calls between elements whose Azure resources have **no network path**), plus **AI validate** for the layers. Code: `src/layernotation.js` (catalog, symbols, rules), `src/layercanvas.js` (editor), `src/layers.js` (main window), `src/layerwin.js` (second window), `src/layerdemo.js` (demo templates), `src/layer3d.js` (3D view and simulations).

## Business case, people and Scrum (key B)

* **Cost points on every object** of the map and the layers: once or per year, month, day, hour or minute (with a count per month), or **token usage** (requests per day × tokens per request × price per 1M tokens); start at the plan start, at go-live or in a given month, with duration and growth.
* **People**: groups of people (rate per hour, day, month or year, FTE %) responsible for objects; phase Build (until go-live), Run (from go-live) or the whole period.
* **Report**: monthly costs by category, benefits, cumulative result, break-even, capital needed, ROI, NPV, the **sweet spot** of the build team size, cost drivers by object, layer and group; CSV export.
* **Scrum**: product and sprint backlog linked to objects (optionally through the layers), sprint and release **burn-down**; the go-live follows from the remaining backlog and the velocity.
* Code: `src/econ.js` (calculations, unit-tested), `src/econui.js` (view, Properties panel). Data: `model.econ` in the project file.

## Voice input (speech to text)

Talk to the AI desk and the project agent instead of typing: microphone button or `Ctrl+M`, Whisper (base, small or large-v3 turbo, multilingual) transcribes locally via Transformers.js in the main process. The model is downloaded once in **Settings › Voice input**; nothing is spoken back (`src/voice.js`, `stt:*` in `main.js`).

## Use cases: what the solution delivers

The **Use cases** tab connects a user (actor) with the service they get and the steps through the architecture, for example *"Visitor asks the speedbrain chatbot about John Loschnig"*.

* Fields: name, user story ("As a … I want … so that …"), user (start), delivering service (end), value, service level, ordered steps with a short text each.
* **Suggest path** finds the route from user to service; **Pick on map** records the steps by clicking components (Enter = done, Backspace = remove last, Esc = cancel).
* **Focus** dims everything else and numbers the steps; **Play** sends the request step by step with captions; **Step by step** lets you present each hop manually (◀ ❚❚ ▶|).
* The focused use case is the request path of **Simulate**. Use cases appear in arc42 (section 1 and the runtime view with ▶ Play on map), in the PowerPoint, the repository and the search.
* The built-in blueprints come with one example use case.

## Lines for presentations

* The **Lines** button (bottom right) and the legend in Properties: show / hide each connection type, click a name to show only that type, ▶ plays every line of a type from start to end, **≋ Flow** animates all visible lines.
* Each connection: animation (flow start → end, end → start, off), ▶ Play start → end, ⇄ swap direction.
* **Line types…**: define your own types (name, colour, width, style, arrow, default animation) and choose how the security simulation treats them (like traffic, private link, peering, identity, logs, sync, or drawing only).
* **Presentation mode** (`P`): hides the side panels, keeps the Lines panel and the use-case player; `P` or `Esc` leaves it.

## Custom boxes and own properties

* **Custom box** (palette group *Custom*): your own building block with type name, icon, colour, layer and description, e.g. *Public website*, *ERP*, *Partner API*.
* **Own properties** on every component: free key/value pairs (owner, URL, SLA, cost centre …), shown on the technical sheet, exported and searchable.

## Icons: right-click menu and notes

Right-click any icon: **Technical view**, **Architecture view**, **Notes…** (the same buttons sit at the top of the Properties panel).
Notes are a small Markdown editor with live preview: **bold**, *italic*, headings, lists, `code`, web links and links to other components (`[text](node:id)`, `[[Name]]` or the ◆ button). Icons with notes show a blue badge; notes also appear on the technical sheet.
With Settings → Notes switched on, notes are exported to the repository as `docs/notes/*.md` (component links become links to the other notes or to `technical-components.md`). Switched off (default), notes stay in the app and are removed from the repository copy of the project file.

## Search everything (Ctrl+K)

One search over all projects: components, notes, decisions, KPIs, stakeholders, goals, constraints, containers, arc42 sections and the technical descriptions of every Azure service in the catalog. Results show the project and jump to the map, the technical sheet or the arc42 section (switching projects if needed).

* **Keyword search** (always on): BM25 ranking, accent folding (ä = a, ß = ss), prefix and compound-word matching, so German and English both work.
* **Semantic search** (Settings → Search): multilingual **BGE-M3** (BAAI, ONNX int8, about 570 MB, downloaded once from Hugging Face into the data folder) runs locally on the CPU via transformers.js. Embeddings are cached by content hash, so only changes are re-indexed. Keyword and semantic rankings are merged with reciprocal rank fusion.

## Projects and tabs

There is no map without a project. Every open project has its own closable tab below the top bar and is saved automatically to the project library.

* With no project open, a **start page** shows *New project*, *Open project*, the recent projects and the templates.
* A **template** (blueprint or challenge from **Templates**, `Ctrl+T`) is only the starting point of a new project: it opens the new-project wizard with that blueprint chosen.
* Each tab keeps its own map, undo history, zoom position and agent chat. Closing a tab never deletes the project.
* `Ctrl+Tab` / `Ctrl+Shift+Tab` switch tabs, `Ctrl+W` or middle-click closes one, right-click a tab for *Edit project*, *Project library* and *Close other tabs*.
* Open tabs come back after a restart; if all tabs were closed, the start page shows.

## Projects

* **New project wizard**: starts empty. Name, customer, description, goals and blueprint are yours to fill in; KPIs ("what the IT solution must achieve"), stakeholders, ADRs and constraints come as presets only when you tick *Start with presets*. You can edit all of it later in Project → Edit. While you type, it shows similar existing projects.
* **Project agent** (*✦ Describe with the agent…* in the new-project form and in the Project tab, or AI → Project agent…): a conversation with its own system context, specialised on requirements for Azure AI solutions in the EU. It asks about purpose and users, data and sensitivity, goals, measurable KPIs (linked to simulation metrics where they fit), stakeholders, constraints, quality goals, GDPR and the EU AI Act risk class, and fills a draft with open questions. You tick which parts go into the form or the project; nothing changes before. Without an AI provider it walks through the standard questions.
* **Project search**: the project library searches the content of all projects (customer, goals, KPIs, stakeholders, decisions, use cases, components, notes), accent-insensitive, with the matching text shown.
* **KPIs are measured**: every simulation writes its metrics into the project, for example security score, GPU lead time, p95 latency, groundedness, cost per 1,000 conversations, macro F1, fairness gap and rebuild time. Each KPI shows *met* / *missed*.
* **Git repository as the source of truth**: *Project → Create repository* writes arc42, ADRs, technical sheets, KPIs, mind map, PNG, optional PowerPoint, Bicep and scripts, plus a GitHub Actions workflow (OIDC), into the project folder. It can make the folder a local git repo (`git init` + commit), create a GitHub repo (personal token in Settings, encrypted with Windows DPAPI), or both. Running it again commits only what changed. The project file in the repository carries no local paths.
* **Project library**: every project is saved automatically in `%APPDATA%\speedbrain Cloud Simulator\projects`. **Projects** (top bar) or File → Projects… lists them with **Open** (each in its own tab) and **Delete** (closes its tab); deleted projects move to `projects\.trash` and can be recovered from there. Projects can still be exported and imported as `.sbproj.json` files.

## Project folder, notepad and whiteboard

Every project has a folder, created automatically in `Documents\BreachLab\Projects\<repository name>` (Settings → Data → *Project folders*). The folder name is the repository name and the folder is the repository, so nothing has to be created by hand. Projects from older versions get their folder when they are opened; an existing local repository becomes the folder.

* **Files tab** (inspector): the folder as a tree. Drop files from Explorer anywhere on the window or use *Add files…*: minutes, PDFs, Word, PowerPoint, Excel, e-mails (`.eml`, Outlook `.msg`) are copied into `material/`. Notes live in `notes/`, drawings in `whiteboards/`. Programs and scripts are only shown in Explorer, never started.
* **Notepad** (`Ctrl+E`, File → Project folder): the editor of Visual Studio Code (Monaco) with tabs, syntax highlighting for about 90 languages, find and replace with regular expressions, multi-cursor, compare (with the saved version, another file or the clipboard), Markdown preview, word wrap and minimap. **Find in files** (`Ctrl+Shift+F`) searches the whole folder, also inside PDF, Word, PowerPoint, Excel and e-mails, and replaces in text files. Encodings and line endings are kept.
* **Whiteboard**: boxes, ellipses, decisions, frames, sticky notes, text, arrows that stay attached to the shapes they connect, freehand pen and eraser; saved automatically as `<name>.board.json` with an SVG and a PNG next to it.
* **The AI agents read the folder**: the AI desk, the project agent and the consultant get the file list, the passages that fit the question (ranked across all documents) and every whiteboard as a description of shapes, frames and connections, plus its picture for models that read images. Answers name the file they rely on. The AI desk can write arc42 chapters or level 2 / level 3 descriptions as Markdown into `notes/`.
* Text extraction runs locally in the main process (pdf.js with `eval` switched off, JSZip for Office files, msgreader for `.msg`, a small MIME parser for `.eml`); results are cached in the data folder. Imported `material/` stays out of Git unless switched on in the repository dialog.

## A new project starts empty

No KPIs, stakeholders, ADRs, goals or constraints, whatever blueprint you choose, so the arc42 view shows only the chapters, each with **Edit project…** and **Describe with the project agent…**. Tick *Start with presets* in the wizard to add the blueprint's KPIs, typical stakeholders, five starter decisions, goals and constraints.

## Blueprints and challenges

Blueprints (score 100): secure AI landing zone, GPU training platform, hybrid RAG chatbot (Teams + SharePoint + campus SQL via self-hosted IR), MLOps with quality gates, Azure Arc + Azure Local.
Challenges (something is forgotten): no firewall, public storage, no MFA, non-EU region, no logging. *Simulate* shows the request path, then animates every realistic attack, breach and exfiltration.
Both start a new project from **Templates** or the start page and never change an open project.

## Azure connection check (Deploy menu)

*Deploy → Check Azure connection…* checks, step by step, whether this PC can deploy to your subscription: Azure CLI, sign-in (`az login` in the browser), subscription, your role assignments, resource providers (register missing ones after confirming), EU region and resource group, model quota per deployment type (with a comparison of EU regions) and GPU quota. Every step explains what it checks and shows the `az` command it runs. Checks are read-only.
Optionally the agent can use a model deployment in your own subscription: Azure OpenAI with your Entra ID sign-in (no key stored; needs the *Cognitive Services OpenAI User* role) or with the account key read once by the CLI and stored encrypted.

## Customer-order simulations (Simulate menu)

| Order | What runs | Charts |
| --- | --- | --- |
| **GPU server / platform** (A10, T4, A100, H100, ND H100) | policy check, vCPU quota per SKU family, approval against budget, provisioning, hardening, handover | timeline, first-week utilisation |
| **Chatbot with Azure and company data** | DPIA, onboarding, indexing, security review, evaluation (groundedness, relevance), red team, load test, live demo chat with citations | indexing, evaluation, red-team, latency, breakdown |
| **ML training with quality focus** | data validation, training with early stopping, evaluation, responsible AI, quality gates, canary | live loss and accuracy curves, confusion matrix, fairness, gates, canary |

For ML you can inject *overfitting, label leakage, class imbalance, drift or label noise*. Each one makes the matching gate fail and explains why. Prices and durations are illustrative and can be edited in the order form.

## Infrastructure as code (Deploy menu)

* **Bicep** generated from the map: VNets with `cidrSubnet()`, peering, Azure Firewall with policy and route tables, private endpoints with private DNS zones, Foundry / AI Search / Storage / Key Vault / AML / AKS / VMs, role assignments for managed identities, diagnostic settings.
* **Deployment stacks** make destroy and rebuild reliable:
  * deploy: `az stack group create … --action-on-unmanage deleteAll`
  * destroy: `az stack group delete … --action-on-unmanage deleteAll`
  * preview: `az deployment group what-if`
* Simulated deploy / destroy / rebuild with a timeline, or **run with Azure CLI** (requires `az login`). Run *Deploy → Check Azure connection…* first: it checks sign-in, subscription, permissions, resource providers and quota, and fills in the deployment settings. Deploy and destroy ask for confirmation in a native dialog.
* Review SKUs, model versions and API versions before production use.

## AI keys, local AI and the judge

Settings take an API key for Anthropic, OpenAI or Azure OpenAI, encrypted with Windows (DPAPI). The key is never written to project files or shown to the window.

**Prompt caching** (Anthropic, on by default): the instructions of each agent and the earlier turns of a conversation are sent with `cache_control` (an explicit breakpoint after the system prompt, automatic caching for the conversation), so follow-up questions are faster and cached input costs a tenth or less. Choose 5 minutes or 1 hour in Settings; the settings show the cache share and the input cost of the session.

**Local AI**: choose *Local AI* and enter the address of any OpenAI-compatible server on your PC or in your network: Ollama (`http://localhost:11434/v1`), LM Studio (`http://localhost:1234/v1`), vLLM, llama.cpp or LocalAI. **Load models** lists what the server offers. Nothing leaves your network. For good plans and drafts use a model of about 14B parameters or larger with a context window of at least 32k tokens (Ollama: `OLLAMA_CONTEXT_LENGTH=32768`).

* **AI validate** (top bar): the LLM judges the map (pass/fail, findings, attack paths), the app animates the result and the verdict appears in the AI desk.
* The architecture consultant and the project agent work through the AI desk (see above); without a key the consultant uses offline playbooks.

## Company network and proxy

**Settings → Network and proxy** makes BreachLab work behind a company proxy: Windows proxy settings (default, including PAC/WPAD), a PAC address, a manual proxy with exceptions, or no proxy. Every connection of the app uses it, and `git` and the Azure CLI started by BreachLab get it as `HTTPS_PROXY`. Windows sign-in at the proxy (Kerberos, NTLM) works by itself; a separate proxy user and password are stored encrypted. Company certificates for TLS inspection are trusted from the Windows certificate store. **Save and test connections** checks the AI provider, GitHub, Hugging Face and Azure in one go and explains failures.

## Export

* **PowerPoint** (13 slides, speedbrain style, native KPI chart, diagrams).
* **Mind map**: interactive viewer; export to PNG, SVG, FreeMind `.mm` or markmap `.md`.
* **Infographic** (one-page summary, NotebookLM style): export to SVG or PNG.
* **PNG** of the map.

## Run and build

```
git clone https://github.com/speed-brain-ai/breachlab.git     # or --branch v<version> for a release
cd breachlab
npm ci
npm start          # run from the source
npm run dist       # dist\BreachLab-<version>-portable.exe
```

Requires Git and Node.js 22.12 or newer (Electron 45 needs it to install). Optional tools: Azure CLI (real deployments).
A build of your own is not downloaded, so it carries no download mark and Windows SmartScreen does not ask. The downloaded release exe is not code-signed, so SmartScreen shows a warning on its first start ("More info → Run anyway"); the release notes explain it.

## Release info and license

All release data lives in **`build/release.json`**: app name (`productName`), `version`, release date, channel, author, e-mail, website, GitHub repository, `license` and the release notes shown in Help → About.

1. Edit `build/release.json`.
2. `npm start` or `npm run dist` applies it to `package.json` automatically (`npm run release` does it on its own and checks the values).
3. The window title, menu, About dialog, exe name (`<Name>-<version>-portable.exe`), PowerPoint, generated READMEs and Bicep comments use the new name.

Settings and stored keys stay in `%APPDATA%\speedbrain Cloud Simulator` (the folder name of the first releases), even after a rename.

**License**: BreachLab is licensed under the **Apache License 2.0** (`LICENSE`, `NOTICE`). The models keep their own licenses: BGE-M3 (BAAI) is MIT; models used through an API (Anthropic, OpenAI, Azure OpenAI) are governed by the provider's terms. Bundled libraries and fonts are listed in `THIRD_PARTY_LICENSES.md` (`npm run third-party` regenerates it).

## Release pipeline: GitHub → Hugging Face

GitHub is the channel from development to production and the only download source of the Windows client. Hugging Face links to the GitHub release and hosts the web demo. Step by step, including the one-time setup: [docs/RELEASING.md](docs/RELEASING.md).

```
.\scripts\release.ps1            # checks the tag is new, commits, tags v<version> with the release notes, pushes branch and tag
.\scripts\release.ps1 -NoPush    # commit and tag only
```

1. **Tag `v<version>`** (from `build/release.json`) starts `.github/workflows/release.yml`. It first runs the tests (`test.yml`), then on a GitHub-hosted Windows runner checks the tag against `release.json`, runs `npm ci` and `npm run dist` (code-signed with Azure Artifact Signing when that is set up), checks the web demo build, scans the exe with VirusTotal (when `VT_API_KEY` exists) and creates a **draft** GitHub release with `BreachLab-<version>-win-x64.zip`, the portable exe and `SHA256SUMS.txt`; the VirusTotal result is in the release notes.
2. **You test the draft and press Publish.**
3. **Publish** starts `.github/workflows/publish.yml`: it reads `SHA256SUMS.txt` of the release and updates the model card of `speed-brain-ai/BreachLab` (download link to the GitHub release, SHA-256, tag `v<version>`; no binaries). Then it builds the web demo and deploys it to the Space.

One-time setup in the GitHub repository (Settings → Secrets and variables → Actions):

| Name | Kind | Value |
| --- | --- | --- |
| `HF_TOKEN` | Secret | Hugging Face access token of `speed-brain-ai` with write access |
| `HF_REPO` | Variable (optional) | Model repository, default `speed-brain-ai/BreachLab` |
| `HF_SPACE` | Variable (optional) | Space, default `speed-brain-ai/breachlab-demo`; `off` skips the Space |
| `VT_API_KEY` | Secret (optional) | VirusTotal API key; without it the scan is skipped |
| `AZURE_SIGN_ENDPOINT`, `AZURE_SIGN_ACCOUNT`, `AZURE_SIGN_PROFILE`, `AZURE_SIGN_PUBLISHER` | Variables (optional) | Azure Artifact Signing account endpoint, account, certificate profile, publisher (certificate CN) |
| `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET` | Secrets (optional) | App registration with the role *Artifact Signing Certificate Profile Signer*; without signing settings the exe stays unsigned |

**Tests** (`.github/workflows/test.yml`) run on every push and pull request and before every release: syntax check, unit tests (reading AI answers and project files), UI test in Chromium (English and German), web demo test and Electron smoke test (including project folder, notepad and whiteboard). Locally:

```
node tests/unit_test.js
pip install playwright && python -m playwright install chromium
python tests/ui_test.py
node scripts/build-space.js && python tests/space_test.py
npx electron tests/electron_smoke.js
```

A failed Hugging Face step can be repeated without a new build: Actions → *publish* → *Run workflow* with the tag. The same by hand (for example from your PC): `python scripts/hf_publish.py --from-github v<version>`.

## Hugging Face

```
pip install -U huggingface_hub
hf auth login
python scripts/hf_publish.py --from-github v2.7.1     # model card for a GitHub release (download link + SHA-256)
python scripts/hf_setup.py remove-binaries            # once: delete old release zips from the Hugging Face repository
python scripts/hf_mirror_bge.py                       # copies the BGE-M3 ONNX files (tokenizer + quantized model, MIT) to speed-brain-ai/bge-m3-onnx
python scripts/hf_setup.py collection                 # collection "BreachLab by speedbrain.ai": model card, Space, BGE model
python scripts/hf_setup.py public                     # make repository and Space public (private: back again)
python scripts/hf_scan_status.py                      # security scan result of every file, per scanner
```

The app loads BGE-M3 from **`speed-brain-ai/bge-m3-onnx`** (Settings → Search and data → model source) and falls back to `Xenova/bge-m3` while that copy does not exist yet.

**Why the client is not on Hugging Face.** Hugging Face runs every uploaded file through ClamAV. ClamAV marks the release zip as *unsafe* ("1 infection") without naming a finding: unpacked (zip → portable exe → app) the build is about 860 MB, beyond ClamAV's default scan limits. Users would see a red warning, so the client is published on GitHub only. `python scripts/hf_scan_status.py` prints each scanner's verdict for the files on Hugging Face, `python scripts/hf_scan_probe.py` checks whether the scan reports size limits. Code signing (for example Azure Trusted Signing) helps with Windows SmartScreen.

## Web demo (Hugging Face Space)

The web demo is the same app in the browser, built from `src/` by `node scripts/build-space.js` into `build/space/` (a static Space, no server). It runs every local simulation: security simulation, chaos, customer orders, deployment timeline, organize view, arc42 and technical levels, exports, the handbook and the offline AI desk. Everything that needs money or your machine is switched off and opens a "Download the Windows client" dialog instead: AI models and API keys, Azure CLI and the connection check, local Git repositories and GitHub, icon folders and semantic search. Projects are stored in the browser (localStorage).

```
node scripts/build-space.js                                   # build/space/
python scripts/hf_space_deploy.py --private                   # first deploy, private
```

Links in the demo (download, video, website) come from `web/demo.config.json`. Set the video link once it is on YouTube: `node scripts/set-video.js https://www.youtube.com/watch?v=…` (updates `demo.config.json` and the video block in this README).

## Keyboard

`Ctrl+T` templates · `Ctrl+E` notepad and whiteboards · `Ctrl+Shift+F` find in files · `Ctrl+W` close tab · `Ctrl+Tab` next tab · `Ctrl+K` search · `Ctrl+J` AI desk · `F1` handbook · `P` presentation mode · `M` level map · `Alt+↑ / Alt+↓` layer up / down · `3` 3D view · `B` business view · `F2` rename layer element · `L` layered view · `F` fit · `O` organize · `Ctrl+A` select all · `Space`+drag pan · `Del` delete · `Ctrl+Z / Ctrl+Y` undo/redo · `Ctrl+S` save · `Ctrl+O` import project file · `Ctrl +/−/0` UI zoom · right-click icon menu · `Esc` stop animation.

## How to cite

If you use BreachLab in your work, teaching, a publication or a workshop, please cite it. GitHub shows the same data under **Cite this repository** (from `CITATION.cff`).

> Loschnig, J. (2026). *BreachLab* (Version 3.0.0) [Computer software]. speedbrain. https://github.com/speed-brain-ai/breachlab

```bibtex
@software{loschnig_breachlab,
  author    = {Loschnig, John},
  title     = {BreachLab},
  version   = {3.0.0},
  year      = {2026},
  publisher = {speedbrain},
  license   = {Apache-2.0},
  url       = {https://github.com/speed-brain-ai/breachlab}
}
```

`npm run release` keeps the version and date in `CITATION.cff` and in this section in step with `build/release.json`.

## About

Help → About shows name, version, release notes, license and QR codes for website, e-mail, LinkedIn, GitHub and the vCard, all taken from `build/release.json`.
© John Loschnig · speedbrain.ai · mail@johnloschnig.de
