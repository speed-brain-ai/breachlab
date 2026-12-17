# BreachLab handbook

## What BreachLab is
BreachLab is a desktop app for designing, explaining and testing Azure AI solutions, including the connection to the company campus. You draw the architecture as a map, describe what it delivers to users (use cases), and let the app check it, animate it and document it.
What BreachLab simulates: a rule engine with about 50 rules checks the design for missing controls (network exposure, identity, data protection and EU rules, monitoring, governance, cost, DevOps). Paths through the map (for example from the internet or an attacker to your data) are analysed on the graph of connections.
What it does not simulate: real network packets, IP addresses, ports, NSG rules or real attacks. Whether a deployed environment is really closed is shown by `what-if`, a test deployment, Azure Policy and Defender for Cloud.
The customer-order simulations (GPU, chatbot, ML training) and the deployment timeline are scripted with example numbers. They are for learning and presenting, not for sizing.

## Quick start
1. Every map belongs to a project. Start a new project from **Templates** (top bar, `Ctrl+T`) or the start page, for example **Hybrid RAG chatbot**: the **New project** wizard opens empty with that blueprint chosen. Enter a name and press **Create project**; it opens in its own tab.
2. Open the **Use cases** tab on the right and press **▶ Play**: the request runs step by step from the user to the service.
3. Press **Simulate**: the security check runs, findings appear in the **Findings** tab and attacks are animated.
4. Double-click a component to see how it works (technical level); switch to **Architecture** for the arc42 document.
5. Use **Deploy → Bicep** to see the infrastructure code, **Export → PowerPoint** for a deck.
6. Ask the **Agent** (button in the top bar, `Ctrl+J`) anything about the app or your architecture.

## Starting from scratch
Choose **File → New project…** (or **New project…** on the start page). The wizard starts empty with the blank blueprint; the project opens in its own tab.
A good order for a new solution:
1. Write down the use case first: who uses it and what do they get? (Use cases tab → New use case.)
2. Place the user (Employees or Internet) and the service that delivers the result (for example App Service + Microsoft Foundry).
3. Add the containers: tenant, subscription, region, VNet. Components inside a container rectangle belong to it.
4. Connect the components along the request (traffic), then add identity (Entra ID), private endpoints and DNS, firewall and monitoring.
5. Run **Simulate** after each step and fix the findings.
6. Ask the Agent "Build the use case step by step" to let it propose and draw the missing parts with you.

## The three levels and the level map
BreachLab shows every project on three linked levels:
- **Architecture** (arc42): goals, use cases, stakeholders, constraints, system context, building blocks, runtime view, deployment, decisions (ADRs), quality, risks, glossary.
- **Logical**: the interactive map with components, containers and connections.
- **Technical**: the **Workflow** shows the request flow of a use case (or the shortest employee request) as technical steps: what each component does, its key settings, the connection type to the next step, identity and secrets on the left, logging on the right. Click a step for its sheet: how it works, how it is built, configuration, security, cost drivers, connections, Bicep snippet, your notes and own properties. **Components** lists all sheets as cards; **⇢ Workflow** brings you back.
**Required chapters**: each project marks the arc42 chapters it must fill (default: introduction and goals, stakeholders, constraints, context, solution strategy, building blocks, decisions, quality requirements, risks). The architecture view shows *Required chapters: n of m complete*, marks them in the table of contents (✓ complete, ! missing) and in each heading says what is still missing. **Choose required chapters…** changes the set for the project; the arc42 document in the repository lists them as well.
Drill down: double-click a component (logical → technical), click a building block in arc42 (architecture → logical). Right-click a component for **Technical view**, **Architecture view** and **Notes**.
The **level map** (`M` or the layers button) shows the three levels as planes and where you are.

## Layers: ArchiMate and C4 above the map
The logical map shows the Azure side: network, identity and services. The layers above it show what the solution is for: business services, processes, applications and their parts. Choose the **layer notation** per project, in the new-project dialog or in the **Project** tab:
- **ArchiMate 3.2**: *Strategy & Motivation* (stakeholders, drivers, goals, requirements, capabilities, value streams) → *Business* (actors, roles, processes, functions, events, business services, business objects) → *Application* (application components, interfaces, services, data objects) → the map as the **Technology** layer.
- **C4 model**: *Context* (people, the software system, external systems) → *Containers* (web apps, single-page apps, APIs, functions, workers, databases, queues, storage, caches, AI model endpoints) → *Components* (controllers, services, repositories, gateways, handlers) → *Code* (packages, modules, classes, functions, tests; interfaces and tables under *Advanced*) → the map as **Deployment**. Code elements carry a **repository link**: a full GitHub URL, or a path that is resolved against the project repository; ↗ opens it. On the code level the relationships *contains* and *tests* are available too (*implements* and *extends* for class hierarchies). In C4 the containers are deployed (linked to the map), not components or code; the map button therefore reads *Deployment* (ArchiMate: *Technology*).

**Import the code level from a repository.** On the Code level, *Import from repository…* (Properties panel, nothing selected) reads **Python** and **JavaScript / TypeScript** from a local folder (a clone; the project repository is preset) or from a **Git URL** (https or git@, optional branch; cloned shallow and read-only into the app's data folder, Git must be installed; private repositories need your Git credentials). Optional: only one subfolder, *packages and modules only*, with or without tests. The import creates packages (folders), modules (files), classes and functions with their docstrings, the folder/file structure as *contains*, imports as *uses* and base classes as *extends*; each element links to its line in GitHub or GitLab. *Import again* updates the elements and keeps their positions and component assignments; what no longer exists in the code is removed; elements you drew yourself stay. Then select the packages or modules (frame, Ctrl+click) and choose the component under **Assign to** in the Properties panel: everything inside a package counts as assigned. One finding lists the code elements that still belong to no component. The scanner reads the structure line by line (no execution); dynamic imports and generated code are not seen. Limit: 3000 files and 600 elements per import (choose a subfolder or *modules only* for big repositories).
- **None**: only the map, as before.
The layers appear in the top bar between *Architecture* and *Logical*. Each layer has its own canvas and its own palette: on the left you only see the elements of the current layer, and the search filters inside it. Drag an element onto the canvas (or click it), connect two elements by dragging from a dot on its edge, rename with a double-click or `F2`, and choose the relationship kind in the Properties panel (ArchiMate: serving, flow, triggering, access, assignment, realization, composition, aggregation, influence, specialization, association; C4: uses, sends to, reads / writes).
**Cross-layer links** connect an element with the layer below: *served by* / *realised by* (ArchiMate), *contains* (C4 system → container → component) and *runs on* / *deployed on* (application component or container → Azure resource on the map). Add them in the Properties panel under the layer below. The badges ↑ and ↓ on an element count its links up and down.
**Drill down, top down**: right-click an element for *Drill down →* and *Drill up →*, or select it and press `Alt+↓` / `Alt+↑`. Drilling down opens the layer below and highlights only what belongs to the element; elements you add there are linked to it automatically. On the map, right-click a resource (or select it and press `Alt+↑`) to see which applications or containers run on it. Without a selection, `Alt+↑` / `Alt+↓` simply moves one layer up or down; the ▲ / ▼ buttons at the bottom right do the same.
**Second window (dual screen)**: the ⧉ button (top bar or layer canvas) or *View › Second window (layers)* opens a layer view in its own window, on the second screen if there is one. It starts one layer below the main window; choose any layer there, or **Follow main window**. Both windows edit the same model (undo with `Ctrl+Z` in either window), and selecting an element in one window highlights what is linked to it in the other. The Azure map is shown read-only in the second window.
**Missing connections**: the layer check runs live and marks elements with a coloured dot. It reports components or containers that run on nothing, business processes and services nothing supports, orphaned application elements, containers without a parent system, container calls between systems that are not related in the context layer, data objects nobody accesses, and **elements that talk to each other although their Azure resources have no network path** (traffic, private link or peering). The findings are in the Properties panel of each layer and in the **Findings** tab; *Add it* fixes a missing relationship in one click. **AI validate** on a layer level (or *AI check layers* in the second window) lets the AI judge look for further gaps; on the logical level it checks the layers together with the security simulation.
Switching the notation keeps the elements of the other notation in the project; they reappear when you switch back.
**Editing on every layer** works like on the map: drag a frame on empty space to select several elements, `Ctrl`/`Shift` + click adds or removes one, drag one of them to move the group, arrow keys nudge it, `Del` deletes it in one undo step, `Ctrl+A` selects the whole layer. `Space` + drag or the middle mouse button pans, the wheel zooms, `Shift` + wheel scrolls sideways. **⇶ Arrange** (`O`) sorts the layer into a left-to-right flow along its relationships.
**3D view** (`3`, the cube button in the top bar, or **◈ 3D** at the bottom right of a layer): all layers as stacked planes, from the top layer down to the Azure map, with the relationships inside each layer, the cross-layer links (dashed) and the network on the map. Drag to rotate, right-drag or `Shift` + drag to pan, wheel to zoom; click an element to light up its chain through all layers, **right-click** it to see and edit its properties in the Properties panel without leaving 3D (from the second window they appear in the main window), double-click to open it in 2D. The distance between the planes, labels and auto-rotation can be changed in the bar.

The **legend** (bottom left, foldable) names the planes and the line styles: **solid grey** = relationship inside a layer (uses, calls, flow), **dashed** = link between layers (realizes, runs on, deployed on), **solid blue** = network on the Azure map (traffic, private link, peering), **dotted** = other map connections (identity, logs, sync, own line types), each with its count, plus the colours of the simulations. The **step list** of a simulation (right) shows every step as a numbered card from the start: type (call, down, network, answer up, blocked, attack, impact), layer, and the elements as chips; the running step is highlighted, a progress bar and *n / m* show where it is, a summary closes it. Hover a step to light up its hop in 3D, click an element chip to select it and centre the camera on it, ↗ or double-click to open it in 2D; ▾ folds the list, ✕ hides it.
**Simulations through the layers** (3D view, or *Simulate › Layer simulation 3D*):
- **▶ Request flow** sends one request, hop by hop: it starts at one element of the layer you were looking at (choose it in *Start:*, or click an element), follows the calls inside the layer as long as they lead deeper, goes down layer by layer to the Azure resource, continues on the map (for example API gateway → model), and the answer travels back over the network to the entry resource and up the same way to the start. If the answer has no network path back, it stops with a red ✕.
- **☠ Breach** runs an attack path from the security findings along the map, or, when you have clicked a resource on the Azure plane, asks *what if it is compromised?*: the attacker comes from the nearest entry point. The damage then rises through the layers above: what runs on the resource, who calls it, which business processes and capabilities depend on it.
The log on the right lists every step; `Esc` or ■ stops. **Reset view** brings everything back to the start: camera, selection, no simulation traces.
The second window has the 3D view too (**◈ 3D**), so the 3D picture can run on the second screen while you edit on the first.
**Layer demos**: *Templates › Layer demos* has the hybrid RAG chatbot with every layer filled in, once opening in ArchiMate and once in C4 (both notations are in each demo; switch in the Project tab to compare). A few gaps are left in on purpose, so the layer check has something to find.

## Business case, people and Scrum
**Business view** (`B`, or the chart button in the top bar): the cost-benefit calculation and the delivery of the project, month by month over a horizon (36 months by default). Everything is part of the project file; every change is one undo step.
* **Cost points on every object**: an Azure resource, a container, a component, a class, or the whole project. An amount **once** or per **year, month, day, hour or minute**; for days, hours and minutes the count per month (empty = all the time, e.g. 730 hours a month). Or **token usage**: requests per day × input and output tokens per request × the price per 1M tokens (enter the current price of your model). Each starts at the plan start, at **go-live** or in a given month, with an optional duration and growth per month. Quick entry in the Properties panel of the object (*Costs and delivery*), details in the tab *Cost points*.
* **People**: groups with one or more people (rate per hour, day, month or year, FTE %). Assign objects to a group in the Properties panel, from a multi-selection (*Assign the n objects to a group*) or in the tab *People*. Phase **Build** runs until go-live, **Run** from go-live, **Whole period** always; the cost of a group is shared among its objects.
* **Benefits**: saved working time, avoided licences, more revenue, usually from go-live with a ramp-up.
* **Report**: cost over the horizon, benefit, net result and ROI, **break-even** month, **capital needed** (lowest point of the cumulative result), go-live, net present value; costs per month by category (one-off invest, running costs, tokens, people in build and run) with the benefit line, the cumulative result, the **sweet spot** of the build team (for each team size: when the backlog is done, what it costs, what the solution earns over the horizon; each extra person costs some coordination) and the cost drivers by object, layer and group. *CSV* exports the months for Excel.
* **Backlog**: product backlog and sprints with stories, bugs and tasks, points, status and the date they were done. Link each item to the objects it changes; with **⛓** it also counts for the objects linked to them through the layers (the work on a component counts for its container and the Azure resource it runs on).
* **Burn-down**: sprint burn-down (ideal against remaining points, today) and release burn-down with the forecast from the velocity, for the whole project or one object (*Burn-down* in its Properties panel). The **go-live** of the business case follows the backlog automatically: remaining points ÷ velocity (measured in the finished sprints, or points per person and sprint from *Assumptions*); or set a fixed month.
The layer demos (*Templates › Layer demos*) come with a complete example: cost points, two groups, benefits, five sprints and a product backlog.

## Working on the map
- **Add**: drag a component or container from the palette on the left (search field at the top of the palette).
- **Connect**: hover a component and drag its small handle onto another component. The connection type is guessed and can be changed in Properties.
- **Select**: click; the Properties tab shows settings such as public access, MFA, region or SKU. Settings drive the security rules.
- **Select several**: drag a frame on empty space (or on a container's body); `Ctrl+A` selects everything; `Ctrl`/`Shift` + click adds or removes one object. Drag one of the selected objects to move all of them, the arrow keys nudge them (Shift: larger steps), `Del` deletes them in one step, `Esc` clears the selection.
- **Delete**: `Del`. **Undo / redo**: `Ctrl+Z` / `Ctrl+Y`.
- **Zoom and pan**: mouse wheel at the cursor (15–400 %), `F` fits the map, Shift + wheel pans sideways. **Space + drag** or the middle mouse button pans.
- **Organize** (`O`, button next to the zoom, View → Organize view, or ask the AI desk "organize the map"): sorts the components into a logical flow from left to right (users → campus → network edge → application → AI → private endpoints → data). Identity sits above the flow; security operations, governance and DevOps below it. Containers stay containers and grow or shrink to their content; inside each column the order is chosen to reduce crossings. With an AI provider the agent decides the stage of every component, including custom boxes, and describes the flow in one sentence; without one the catalog rules decide. The message shows crossings and connections over other components before and after; `Ctrl+Z` restores the previous layout.
- **Layered view** (`L`): the same map bottom-up in layers from technology to tenant, with the five pillars (cost, governance, security, EU data protection, people/DevOps).
- From 130 % zoom each icon also shows its service type.

## Connection types and lines
Built-in types: **traffic**, **private link** and **peering** carry packets in the simulation; **identity**, **logs** and **sync** are relationships.
- **Lines panel** (button **Lines**, bottom right) and the legend in Properties: tick boxes show or hide a type; click a type name to show only that type (click again for all); **▶** draws every line of that type from start to end; **≋ Flow** animates all visible lines.
- Per connection (select it): animation **flow start → end / end → start / off**, **▶ Play start → end**, **⇄ Swap direction**.
- **Line types…**: define your own types with name, colour, width, style, arrow and default animation, and choose how the simulation treats them (like traffic, private link, peering, identity, logs, sync, or drawing only). Deleting a type turns its connections into the kind it behaved like.
- **Presentation mode** (`P`): hides the side panels; the Lines panel and the use-case player stay. `P` or `Esc` leaves it.

## Custom boxes and own properties
- **Custom box** (palette group *Custom*): your own building block. In Properties set the type name (for example *Public website*, *ERP*, *Partner API*), icon, colour, layer and a description. The description appears on the technical sheet.
- **Own properties**: every component has a list of free key/value pairs (owner, URL, SLA, cost centre…). They show on the technical sheet, in exports and in the search.
- Custom boxes are not deployed by Bicep; they are documentation and simulation elements.

## Use cases
A use case says what the solution delivers to a user: user story, user (start), delivering service (end), value, service level and the ordered steps through the map.
- **New use case** in the Use cases tab. **Suggest path** finds the route from user to service over the connections. **Pick on map** records steps by clicking components (`Enter` = done, `Backspace` = remove last, `Esc` = cancel).
- **Focus** dims everything else and numbers the steps. **▶ Play** runs the request with captions; **Step by step** lets you present each hop with ◀ ▶|.
- The focused use case is the request path of **Simulate**.
- Use cases appear in arc42 (section 1 and the runtime view with ▶ Play on map), the PowerPoint, the repository and the search.
- Good user stories follow: "As a <role> I want <capability> so that <benefit>".

## Security simulation (Simulate)
**Simulate** first sends the request (the focused use case or the shortest path from the employees to the AI service), then runs the rule engine and animates every realistic attack: exposure, breaches and data exfiltration.
- The score (0–100) is in the status bar; findings are listed by severity in the **Findings** tab. Each finding explains why it matters and often has **Fix**, which changes the map.
- The rules cover: public endpoints, missing private endpoints and private DNS, uncontrolled egress, firewall without FQDN allow-list, WAF, public IPs; Entra ID, MFA, PIM, device compliance, API keys instead of managed identity, secrets in pipelines; non-EU regions, global deployments, DPIA, EU AI Act register, oversharing, content safety; logs, Sentinel, Defender, backup; policy, budgets, idle GPUs, infrastructure as code, approvals, branch protection, Azure Arc, untrusted MCP tools.
- The **Challenges** under **Templates** each forget one control, to practise. Each starts a new project with the challenge as blueprint.

## AI desk
The AI desk is the one place for every AI question: **Ask AI** in the top bar, `Ctrl+J`, or the **AI** chip in the status bar. You do not have to know which agent to pick.
- **Reception**: the desk knows where you are (architecture, logical or technical level, the selected component, the result of the last simulation) and opens with the fitting question and a few suggestions.
- When you describe your problem, the reception hands it to the specialist whose knowledge fits, and a line shows who answers. **Not right?** sends the same question to another specialist. The selector in the header (*Reception (automatic)*, *App guide*, *Project agent*, *Architecture consultant*, *Simulation judge*) fixes one specialist by hand.
- **App guide**: questions about the app (answered from this handbook, with the sections it used), explanations of Azure services and your architecture, use cases built step by step on the map, arc42 content and technical notes.
- **Project agent**: purpose, users, data, goals, KPIs, stakeholders and constraints of the project. Its changes appear as a *Project draft* card; **Review and apply…** opens the draft so you decide what is taken over.
- **Architecture consultant**: application, model hosting, network security, data and GDPR, cost. It recommends and proposes actions you can apply.
- **Simulation judge**: checks the security of the map and judges the simulation; without an AI provider it runs the local rule engine and lists the findings.
- The routing works locally first (keywords in English and German and where you are); only unclear questions are sent to a short LLM routing call.
It needs an AI provider (Settings → AI): an API key for Anthropic or OpenAI, or a model deployment in your own Azure subscription (Azure OpenAI with your Entra ID sign-in, no key; see **Azure connection check**). Without one it answers from the handbook and the built-in playbooks. With **Semantic search** (Settings → Search and data) the handbook is searched with the multilingual BGE-M3 model, so questions in German or English find the right sections.
Changes proposed by the app guide are listed as a plan; press **Apply step by step** to let it build them on the map, or **Auto-apply** to skip the confirmation.

## AI validate
**AI validate** sends the map as JSON to the language model, which judges it like a security architect and returns findings and attack paths that the app animates. With ArchiMate or C4 layers it also checks them for missing connections (see *Layers*). The verdict also appears in the AI desk. It is a second opinion and can vary between runs; the rule engine is deterministic.

## Customer-order simulations
Under **Simulate**:
- **Order a GPU server / platform**: policy check, vCPU quota per SKU family, approval against the budget, provisioning, hardening and handover, with a timeline and the utilisation of the first week.
- **Chatbot with company data**: DPIA, onboarding, indexing, security review, evaluation (groundedness, relevance), red team, load test and a live demo chat with sources.
- **ML training with quality focus**: data validation, training with live loss and accuracy curves and early stopping, confusion matrix, fairness, quality gates and canary rollout. You can inject overfitting, label leakage, class imbalance, drift or label noise; the matching gate fails and explains why.
Prices and durations are examples and can be edited in the order form. Results are written into the project KPIs.

## Voice input
Talk to the AI desk and the project agent instead of typing (speech to text only; nothing is spoken back). Turn it on in **Settings › Voice input**, choose the model (Whisper base, small or large-v3 turbo, all multilingual) and the language (or automatic detection), and download the model once. Then the microphone button sits next to the input: click it (or `Ctrl+M` in the input), speak, click again. Whisper writes the text into the input on this computer; with *Send right after speaking* it is sent at once. If Windows blocks the microphone, allow desktop apps under *Settings › Privacy & security › Microphone*.

## Projects and tabs
There is no map without a project. Every open project has its own tab below the top bar and is saved automatically to the project library. Switching tabs keeps each tab's map, undo history, zoom position and Agent chat.
- **New project…** opens an empty wizard: name, customer, description and goals are yours to fill in; presets (KPIs, stakeholders, starter decisions) are added only when you tick them.
- A **template** (blueprint or challenge from **Templates**) is only the starting point of a new project: it opens the wizard with that blueprint chosen.
- Close a tab with **×**, middle-click or `Ctrl+W`. Closing a project tab never deletes the project; it stays in the library.
- With no project open, the **start page** shows: new project, open project, recent projects and the templates. The map comes back with a project.
- `Ctrl+Tab` / `Ctrl+Shift+Tab` switch tabs; **+** at the end of the tab bar opens a new project or a project from the library.
- Open tabs come back after a restart. If you closed all tabs, the start page shows.
- Tabs cannot be switched while a simulation runs (press `Esc` first) or while the Agent applies a plan.

## Projects and KPIs
Projects are saved automatically in the library (`%APPDATA%\speedbrain Cloud Simulator\projects`). **Projects** (top bar) or **File → Projects…** lists them with **Open** (or **Show** if it is already open in a tab) and **Delete**; deleting a project closes its tab; deleted projects move to a trash folder and can be recovered there. **Save project as file** and **Import project file** exchange `.sbproj.json` files.
**A new project starts empty**: no KPIs, stakeholders, decisions, goals or constraints, whatever blueprint you choose; the arc42 chapters stay empty and each offers **Edit project…** and **Describe with the project agent…**. Tick **Start with presets** in the new-project form to add the blueprint's KPIs, typical stakeholders, five starter decisions, goals and constraints.
A project holds name, customer, description, goals, KPIs (what the IT solution must achieve), stakeholders (power/interest grid), architecture decisions (ADRs) and constraints, plus the map with its use cases. KPIs show *met* or *missed* after the simulations.
**Searching projects**: the search field in the project library searches the content of all projects, not only the names: customer, description, goals, constraints, KPIs, stakeholders, decisions, use cases, component names and notes. All words must match; accents do not matter ("grune" finds "Grüne"). Each hit shows where it matched, with the words marked. `Enter` opens the first hit in a tab. The new-project form shows **similar existing projects** while you type the name and description, so nobody starts the same project twice.

## Project agent
The project agent helps you describe a project in a conversation. It is one of the specialists of the AI desk and has its own instructions: it works like a requirements engineer for Azure AI solutions in the EU and asks, a few questions at a time, about purpose and users, data and its sensitivity, business goals, measurable KPIs, stakeholders (power and interest), constraints, quality goals, GDPR and the EU AI Act risk class. It writes goals as outcomes, gives each KPI a target, a unit and a direction, links KPIs to simulation metrics where they fit (marked *sim*: BreachLab fills in the actual value), proposes decisions that the requirements force, suggests a blueprint and lists open questions. It marks assumptions and does not invent facts.
- **New project**: **✦ Describe with the agent…** in the new-project form. Its draft appears on the right; **Use in the form** fills the form. KPIs, stakeholders, constraints and decisions from the agent are added to the blueprint presets when you create the project (same name replaces the preset). **Continue with the agent** goes back to the conversation.
- **Existing project**: **✦ Describe with the agent…** in the Project tab (or AI → Project agent…). It knows the project, its map and its decisions. **Apply to project** takes over what you tick: name, customer, description, goals and constraints are replaced, KPIs, stakeholders and decisions are added or updated by name; nothing is removed. New decisions get the status *Proposed*.
- Nothing changes until you apply. Each part of the draft has a checkbox; *new* or *changed* shows what differs.
- **Draft language** (English or Deutsch) sets the language of the draft; the agent replies in the language you write in.
- Without an AI provider it goes through the standard questions (purpose, name, data, goals, KPIs, stakeholders, constraints) and fills the draft from your answers. KPIs written like `Answer time p95: 3 s` get a target and a unit.

## Project folder
Every project has a folder. BreachLab creates it when the project is created, in `Documents\BreachLab\Projects\<repository name>` (change the place in **Settings → Data → Project folders**). The folder name is the repository name, and the folder is the repository: **Repository…** writes the arc42 documents, Bicep and the rest into it. Projects from older versions get their folder when you open them; if a project already had a local repository, that becomes its folder.
- `material/`: what you bring in: minutes, PDFs, Word, PowerPoint, Excel, e-mails (.eml, Outlook .msg), images. Drop files from Explorer anywhere on the window, or use **Add files…** in the **Files** tab; they are copied, the originals stay where they are.
- `notes/`: your Markdown notes. `whiteboards/`: your drawings.
- The **Files** tab (inspector) shows the folder: filter by name, click to open, right-click or **⋯** for *Ask the AI about this file*, *Show the text the AI reads*, *Open with its program*, *Show in Explorer*, *Rename…* and *Move to recycle bin*. Programs and scripts (.exe, .ps1, .bat …) are never started from BreachLab; they are shown in Explorer.
- Imported material stays out of Git (`material/` in `.gitignore`) unless you switch on *Include imported material* in the repository dialog. Mind customer documents and e-mails in repositories.
- You can also choose another existing folder for a project or rename the folder in **Repository…**.

## Notepad
**File → Project folder → Notepad and whiteboards** (`Ctrl+E`) or a click on a text file opens the notepad over the map; `Esc` or **✕ Map** goes back, the open files stay in their tabs. It is the editor of Visual Studio Code (Monaco):
- Syntax highlighting for about 90 languages (Markdown, JSON, YAML, Bicep, Terraform, PowerShell, Python, SQL, C#, …), bracket colours, multi-cursor (`Alt`+click), `Ctrl+F` find, `Ctrl+H` replace (with regular expressions), `Ctrl+G` go to line, `Alt+Z` word wrap, minimap.
- **Compare ▾**: with the saved version, with another file of the project folder or with the clipboard, side by side or inline.
- **Preview** shows Markdown next to the text (headings, lists, tables, code blocks, task lists).
- **Find in files** (`Ctrl+Shift+F`): searches every file of the project folder, also inside PDF, Word, PowerPoint, Excel and e-mails; *Replace all* changes the text files.
- `Ctrl+S` saves, `Ctrl+Shift+S` saves all, `Ctrl+W` closes a document tab. Encoding (UTF-8, UTF-16, Windows-1252) and line endings stay as they were. If a file is changed outside BreachLab, an unchanged document reloads; with your own changes you choose. Unsaved documents are saved when you switch the project.

## Whiteboard
**New whiteboard** (Files tab, notepad or File menu) opens a white drawing board. Tools: select `V`, move the board `H` (or hold `Space`), pen `P`, box `R`, ellipse `O`, decision `D`, arrow `A`, line `L`, text `T`, sticky note `N`, frame `F` (an area such as a zone or a system), eraser `E`.
- Drag an **arrow** from one shape to another: it stays attached when you move the shapes. Drag its round end points to attach it elsewhere. Double-click a shape or an arrow to write into it; `Enter` edits the selected shape.
- Colours, three line widths, *Fill*, dashed lines and arrow heads on both ends apply to new shapes and to the selection. `Ctrl+Z` / `Ctrl+Y`, `Ctrl+D` duplicate, `Ctrl+C` / `Ctrl+V`, arrow keys nudge, mouse wheel zooms, `Shift+1` fits.
- The board saves itself: `whiteboards/<name>.board.json`, plus `<name>.svg` and `<name>.png` for documents and Git. **PNG** exports a picture.

## The AI agents and the project folder
The AI desk, the project agent and the consultant read the project folder with every question: they get the list of files, the parts of the documents that fit the question best and every whiteboard as a description of its shapes, frames and connections ("Users -> RAG API labelled HTTPS"). When you mention a drawing, models that read images also get its picture. Answers name the file they rely on, for example *(material/kickoff-minutes.pdf)*.
- **Ask the AI about this file** (Files tab, notepad, whiteboard) makes the file the main source for the next questions; for an open document it uses the text in the editor, saved or not.
- The AI desk can write longer texts into the folder, for example an arc42 chapter, the building blocks of level 2 or the inside of a block on level 3: the plan shows *Write notes/… in the project folder*, and after **Apply** the file opens in the notepad.
- Scanned PDFs without a text layer cannot be read; the Files tab's *Show the text the AI reads* shows what the agents see.

## Notes
Every component can have notes: right-click → **Notes…**, or the **Notes** button in Properties. The editor supports Markdown (bold, italic, headings, lists, code), web links and links to other components (`[[Name]]` or the ◆ button). Components with notes show a blue badge; notes appear on the technical sheet. With **Settings → Notes** switched on, notes are exported to the repository as `docs/notes/*.md`.

## Search
`Ctrl+K` searches everything: components, notes, use cases, decisions, KPIs, stakeholders, arc42 sections, the Azure service catalog and this handbook, across all projects. Results jump to the map, the technical sheet, the arc42 section or the handbook.
Keyword search always works (accent folding, prefix and compound-word matching). **Semantic search** with BGE-M3 (Settings → Search) adds search by meaning in many languages; the model (about 570 MB) is downloaded once and runs locally.

## Infrastructure as code and deployment
**Deploy → Bicep** generates `main.bicep` from the map: VNets and subnets, peering, Azure Firewall with policy and routes, private endpoints with private DNS zones, AI and data services, role assignments for managed identities and diagnostic settings. Custom boxes, campus components and management groups or subscriptions are not deployed.
Deployment uses **deployment stacks**, so a whole solution can be created, destroyed and rebuilt from code:
- preview: `az deployment group what-if`
- deploy: `az stack group create … --action-on-unmanage deleteAll`
- destroy: `az stack group delete … --action-on-unmanage deleteAll`
**Simulate deploy / destroy / rebuild** shows a timeline without Azure. **Run with Azure CLI** really deploys: it needs the Azure CLI, `az login` and a subscription, resource group and location in Settings. Run **Deploy → Check Azure connection…** first. Deploy and destroy ask for confirmation. Real deployments cost money: firewalls, gateways and API Management run per hour. Check SKUs and model versions before production use.

## Azure connection check
**Deploy → Check Azure connection…** (also in Settings) checks with you whether this PC can deploy to your Azure subscription. It only asks the Azure CLI read-only questions; nothing in Azure is created or changed unless you press a button that says so and confirm it. Each step explains what it checks and shows the exact `az` command, so you learn the CLI on the way.
1. **Azure CLI installed** (`az version`). If it is missing: install it from Microsoft, restart BreachLab.
2. **Signed in** (`az account show`, `az login`). **Sign in…** opens the Microsoft sign-in in your browser.
3. **Subscription** (`az account list`). Pick the subscription BreachLab should use; it is saved in Settings. The CLI's own default is not changed.
4. **Your permissions** (`az role assignment list`). Deployments need *Contributor* and the right to assign roles (*User Access Administrator*), or *Owner*, because the templates give managed identities access instead of keys.
5. **Resource providers** (`az provider list`). Missing providers make deployments fail with *MissingSubscriptionRegistration*. **Register missing…** registers them after you confirm; it is free and takes a few minutes.
6. **Region and resource group** (`az group show`). Choose an EU region for personal data. An existing group decides the region of the deployment.
7. **Model quota** (`az cognitiveservices usage list`). Shows free capacity per model and deployment type: *Regional* and *Data Zone* keep processing in the EU, *Global* does not. **Compare EU regions** shows where you have quota.
8. **GPU quota** (`az vm list-usage`). Only needed for ML training on GPUs. New subscriptions often have 0; request more in the portal.
9. **Agent on Azure OpenAI** (optional). Pick a model deployment in your subscription for the Agent. With **Entra ID** it uses your az sign-in and no key is stored; you need the role *Cognitive Services OpenAI User* on that account (Owner alone does not allow calling the model). **Test the agent connection** sends a short test message.
The result line says whether the subscription is ready to deploy and which steps to fix.

## Repository
**Project → Repository…** turns the project folder into a local git repository, a GitHub repository (token in Settings), or both, with arc42, ADRs, technical descriptions, KPIs, use cases, mind map, PNG, optional PowerPoint, Bicep, scripts and a GitHub Actions workflow with OIDC, next to your notes and whiteboards. The repository name is the folder name (**Rename…** changes both). Running it again commits only what changed. The project file in the repository carries no local paths.

## Exports
**Export**: PowerPoint deck in speedbrain style (goals, use cases, KPIs, stakeholders, context, architecture, decisions, security, simulations, deployment, next steps), mind map (viewer, PNG, SVG, FreeMind, markmap), infographic (SVG, PNG) and a PNG of the map.

## Settings
Settings (gear in the top bar or **File → Settings…**) has five sections.
- **AI and agent**: a status card shows provider, model, how the key is stored and the last test. **Test connection** sends a short message and shows the result right there: the answer time, or the error with a hint (for example *check the API key*). Provider (Anthropic, OpenAI, Azure OpenAI), model and API key; the key is encrypted with Windows DPAPI, shown as *stored · encrypted*, can be removed and is never written to project files. For Azure OpenAI choose **Entra ID** to use your Azure CLI sign-in instead of a key. The **AI** chip in the status bar shows the same state (grey: off, yellow: not tested, green: works, red: failed) and opens this section.
- **Local AI** (provider *Local AI* in **AI and agent**): any server with an OpenAI-compatible interface: Ollama (`http://localhost:11434/v1`), LM Studio (`http://localhost:1234/v1`), vLLM, llama.cpp server or LocalAI, on this PC or in the company network. Enter the address, press **Load models** and pick a model (required); an API key is only needed if the server asks for one. *Connect directly* (default) keeps the connection away from the company proxy. Nothing leaves your network. The agents send long prompts and expect JSON answers: give the model a context window of at least 32k tokens (Ollama: `OLLAMA_CONTEXT_LENGTH=32768`) and use a model of about 14B parameters or larger (Qwen 2.5, Llama 3.1 or newer, Mistral); small models answer, but plans and drafts get worse. Servers that do not support JSON mode are asked again without it. Image questions to whiteboards need a vision model.
- **Prompt caching** (Anthropic, on by default): the instructions of each agent and the earlier turns of a conversation are kept in Anthropic's cache, so follow-up questions answer faster and cached input costs a tenth or less of the normal price. Writing into the cache costs 1.25× (kept 5 minutes after the last use) or 2× (kept 1 hour; worth it when you work with the AI desk on and off). *This session* shows how many requests were sent, how much of the input came from the cache and what the input cost compared with no caching. Very short prompts are not cached. OpenAI and Azure OpenAI cache long prompts by themselves; local servers do not need it.
- **Network and proxy**: for company networks. *Windows proxy settings* (default) uses the proxy of Windows, including automatic configuration (PAC/WPAD); *Configuration script* takes a PAC address; *Manual proxy* takes `host:port` and exceptions (`*.company.com, 10.*`); *No proxy* connects directly. Every connection of the app uses it: AI providers, GitHub, the search model from Hugging Face, and also `git` and the Azure CLI that BreachLab starts (as `HTTPS_PROXY`). Signing in at the proxy with your Windows account (Kerberos, NTLM) works by itself; enter user name and password only if the proxy asks for a separate sign-in (the password is encrypted like the API keys). Company certificates for TLS inspection are trusted when they are in the Windows certificate store. **Save and test connections** shows for each service whether it is reachable and through which route; any HTTP answer, also 401 or 404, means reachable. The Azure CLI uses its own certificate list: with TLS inspection set `REQUESTS_CA_BUNDLE` to a file with the company root certificate, or ask your IT.
- **Appearance and language**:
  - **Theme**: *Dark · Business* (default), *Light* (daylight and printing), *Light · high transparency* (translucent panels) and *Presentation · Live* (high contrast and larger text for projectors and screen sharing). The cards preview live; **Cancel** restores the previous look.
  - **Font**: IBM Plex Sans, Inter, Source Sans 3, Atkinson Hyperlegible (very legible), Segoe UI or the system font; headings in Literata or the text font.
  - **Language**: English or Deutsch. The window reloads; open tabs stay open. Generated documents (arc42, technical sheets, exports), this handbook, security findings and simulation steps stay in English in this version.
  - **Display**: UI zoom (also `Ctrl` + mouse wheel, `Ctrl +` / `Ctrl −` / `Ctrl 0`). Drag the panel edges to make them wider.
- **Integrations**: GitHub owner and token for repositories; Azure CLI subscription, resource group, location and stack name for real deployments (**Check Azure connection…** fills them in).
- **Search and data**: semantic search with BGE-M3 and its model source (Hugging Face repository, default `speed-brain-ai/bge-m3-onnx`, fallback `Xenova/bge-m3`), notes export to the repository, and the folder with the official Azure icon pack.
Name, version and contact data of the app are in `build/release.json`.

## Web demo and downloads
The **Windows client** is on GitHub Releases (github.com/speed-brain-ai/breachlab): unzip and start the portable exe, nothing is installed. Hugging Face (huggingface.co/speed-brain-ai/BreachLab) has the model card with the download link. The **web demo** (Hugging Face Space speed-brain-ai/breachlab-demo) runs the same app in the browser with all local simulations, the levels, exports and the offline AI desk. AI models and keys, project folders with notepad and whiteboards, the Azure CLI, Git and GitHub, icon folders and semantic search need the Windows client; in the demo they open a download dialog. Projects in the web demo are stored in the browser.

## Keyboard shortcuts
`Ctrl+T` templates · `Ctrl+E` notepad and whiteboards · `Ctrl+Shift+F` find in files · `Ctrl+W` close tab · `Ctrl+Tab` / `Ctrl+Shift+Tab` next / previous tab · `Ctrl+K` search · `Ctrl+J` AI desk · `F1` handbook · `P` presentation mode · `M` level map · `Alt+↑` / `Alt+↓` layer up / down (drills into the selection) · `3` 3D view of the layers · `B` business view (costs, people, Scrum) · `Ctrl+M` voice input in a chat · `F2` rename layer element · `L` layered view · `F` fit · `O` organize · `Ctrl+A` select all · `Space` + drag pan · arrow keys nudge · `Del` delete · `Ctrl+Z` / `Ctrl+Y` undo / redo · `Ctrl+S` save · `Ctrl+O` import project file · `Ctrl +` / `Ctrl −` / `Ctrl 0` UI zoom · `Esc` stop animation · right-click an icon for its menu.

## Azure terms in short
- **Tenant**: the organisation's Microsoft Entra ID directory; all identities and subscriptions belong to it.
- **Management group**: folder above subscriptions to apply policies and access to many subscriptions at once.
- **Subscription**: billing and access boundary that contains resource groups; landing zones use separate subscriptions for connectivity, management and each workload.
- **Resource group**: container for resources with the same lifecycle; deployment stacks deploy into one resource group.
- **Region**: Azure datacentre location, for example Germany West Central; EU regions keep data in the EU.
- **VNet / subnet**: private network in Azure; hub-and-spoke connects workload VNets (spokes) through a central hub.
- **Private endpoint**: a private IP address in your VNet for a PaaS service, so traffic does not use the public internet; needs private DNS zones.
- **Azure Firewall**: central firewall in the hub; controls outbound traffic with an FQDN allow-list.
- **ExpressRoute / VPN gateway**: private connection from the campus to Azure.
- **Microsoft Entra ID**: identity service; **Conditional Access** sets sign-in rules such as phishing-resistant MFA; **PIM** gives admin rights just in time.
- **Managed identity**: identity of an Azure resource, used instead of API keys.
- **API Management**: gateway in front of APIs and models for authentication, quotas and logging.
- **Microsoft Foundry**: platform for AI models and agents (formerly Azure AI Foundry / Azure OpenAI).
- **Azure AI Search**: search index for retrieval-augmented generation (RAG).
- **Azure Machine Learning**: workspace, compute and endpoints to train and serve your own models.
- **Defender for Cloud / Sentinel / Log Analytics**: security posture, SIEM and central logs.
- **Azure Policy**: rules that audit or deny configurations, for example "no public network access".
- **Bicep / deployment stack**: infrastructure as code and the unit that is created and deleted together.

## Troubleshooting
- **The Agent says no API key**: Settings → AI, choose a provider and paste the key.
- **Semantic search shows an error**: the BGE-M3 model is downloaded from huggingface.co on first use; check the internet connection or proxy, then Settings → Search → Download / load model now.
- **Run with Azure CLI fails**: install the Azure CLI, run `az login`, and set subscription, resource group and location in Settings.
- **Windows warns when starting the exe**: the exe is not code-signed; choose "More info → Run anyway".
- **A project is gone**: File → Projects… → Open trash folder; copy the file back into the projects folder.
- **The project I opened from the library did not replace my map**: that is intended; it opens in its own tab. Look at the tab bar.
