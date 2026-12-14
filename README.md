<p align="center">
  <img src="docs/images/breachlab-banner.png" alt="BreachLab" width="100%">
</p>

# BreachLab

**Design it, break it, fix it, before it is real.** BreachLab is a Windows desktop app (Electron) by [speedbrain](https://speedbrain.ai) for designing, simulating and presenting Azure AI solutions, including hybrid connections to the company campus. Forget a firewall, leave storage public or skip MFA, and watch the breach happen. It is built for fast learning, workshops and live demos.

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

## Agent and handbook

* **Agent** (top bar, `Ctrl+J`): chat assistant. It answers questions about the app from the built-in handbook (small RAG: keyword ranking plus BGE-M3 embeddings when semantic search is on) and shows which handbook sections it used, explains Azure services and your architecture, works out use cases with you and builds them step by step on the map (as a plan you apply; every step can be undone), and writes arc42 content (goals, constraints, stakeholders, decisions) and technical notes. Right-click a component → **Ask the agent about it**.
* Needs an AI provider (Settings → AI): an API key for Anthropic or OpenAI, or a model deployment in your own Azure subscription (Azure OpenAI with your Entra ID sign-in, no key stored; set it up in *Deploy → Check Azure connection…*). Without one it answers from the handbook.
* **Handbook** (`F1`, Help → Handbook): user manual with search; it is also part of `Ctrl+K`. Source: `src/manual/handbook.md` (turned into `handbook.js` by `npm start` / `npm run dist`).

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

## Tabs: projects and templates

Every open project and every opened template has its own closable tab below the top bar.

* **Project tabs** hold your own work and are saved automatically to the project library.
* **Template tabs** (purple, labelled *Template*) hold a blueprint or challenge opened from **Templates** (`Ctrl+T`). You can change and simulate them freely, but nothing is written to the library. **Save as project…** turns a template tab into a project; the template itself stays unchanged.
* Each tab keeps its own map, undo history, zoom position and agent chat.
* Closing a changed template asks whether to save it as a project or discard the changes. Closing a project tab never deletes the project.
* `Ctrl+Tab` / `Ctrl+Shift+Tab` switch tabs, `Ctrl+W` or middle-click closes one, right-click a tab for *Save as project*, *Reset to original* and *Close other tabs*.
* Open tabs, including changed templates, come back after a restart.

## Projects

* **New project wizard**: name, customer, start from a blueprint, KPIs ("what the IT solution must achieve"), stakeholders, ADRs and constraints. You can edit all of it later in Project → Edit.
* **KPIs are measured**: every simulation writes its metrics into the project, for example security score, GPU lead time, p95 latency, groundedness, cost per 1,000 conversations, macro F1, fairness gap and rebuild time. Each KPI shows *met* / *missed*.
* **Git repository as the source of truth**: *Project → Create repository* writes arc42, ADRs, technical sheets, KPIs, mind map, PNG, optional PowerPoint, Bicep and scripts, plus a GitHub Actions workflow (OIDC). It can create a local git repo (`git init` + commit), a GitHub repo (personal token in Settings, encrypted with Windows DPAPI), or both. Running it again commits only what changed.
* **Project library**: every project is saved automatically in `%APPDATA%\speedbrain Cloud Simulator\projects`. **Projects** (top bar) or File → Projects… lists them with **Open** (each in its own tab) and **Delete** (closes its tab); deleted projects move to `projects\.trash` and can be recovered from there. Projects can still be exported and imported as `.sbproj.json` files.

## Blueprints and challenges

Blueprints (score 100): secure AI landing zone, GPU training platform, hybrid RAG chatbot (Teams + SharePoint + campus SQL via self-hosted IR), MLOps with quality gates, Azure Arc + Azure Local.
Challenges (something is forgotten): no firewall, public storage, no MFA, non-EU region, no logging. *Simulate* shows the request path, then animates every realistic attack, breach and exfiltration.
Both open from **Templates** in a new tab and never change an open project.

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

## AI advisor and judge

Settings take an API key for Anthropic, OpenAI or Azure OpenAI, encrypted with DPAPI. The key is never written to project files.

* **Advisor** (application, model hosting, network security, data, cost): it gives recommendations and actions you can apply with one click. Without a key it uses an offline playbook.
* **AI validate**: the LLM judges the map (pass/fail, findings, attack paths) and the app animates the result.
* **AI command**: "add Azure Firewall between the agent and the internet" → animated edit.

## Export

* **PowerPoint** (13 slides, speedbrain style, native KPI chart, diagrams).
* **Mind map**: interactive viewer; export to PNG, SVG, FreeMind `.mm` or markmap `.md`.
* **Infographic** (one-page summary, NotebookLM style): export to SVG or PNG.
* **PNG** of the map.

## Run and build

```
npm install
npm start          # development
npm run dist       # dist\BreachLab-<version>-portable.exe
```

Requires Node.js 20+. Optional tools: git (local repositories) and Azure CLI (real deployments).
The exe is not code-signed, so Windows SmartScreen shows a warning on first start ("More info → Run anyway").

## Release info and license

All release data lives in **`build/release.json`**: app name (`productName`), `version`, release date, channel, author, e-mail, website, GitHub repository, `license` and the release notes shown in Help → About.

1. Edit `build/release.json`.
2. `npm start` or `npm run dist` applies it to `package.json` automatically (`npm run release` does it on its own and checks the values).
3. The window title, menu, About dialog, exe name (`<Name>-<version>-portable.exe`), PowerPoint, generated READMEs and Bicep comments use the new name.

Settings and stored keys stay in `%APPDATA%\speedbrain Cloud Simulator` (the folder name of the first releases), even after a rename.

**`LICENSE`** is an empty template. Put the license text there and its short name (for example `MIT`, `Apache-2.0` or `Proprietary`) into `license` in `build/release.json`. The About dialog then shows it with a "view" link.

## Keyboard

`Ctrl+T` templates · `Ctrl+W` close tab · `Ctrl+Tab` next tab · `Ctrl+K` search · `Ctrl+J` agent · `F1` handbook · `P` presentation mode · `M` level map · `L` layered view · `F` fit · `Del` delete · `Ctrl+Z / Ctrl+Y` undo/redo · `Ctrl+S` save · `Ctrl+O` import project file · `Ctrl +/−/0` UI zoom · right-click icon menu · `Esc` stop animation.

## About

Help → About shows name, version, release notes, license and QR codes for website, e-mail, LinkedIn, GitHub and the vCard, all taken from `build/release.json`.
© John Loschnig · speedbrain.ai · mail@johnloschnig.de
