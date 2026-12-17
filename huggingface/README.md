---
license: apache-2.0
language:
  - en
  - de
tags:
  - azure
  - cloud-architecture
  - security
  - simulation
  - arc42
  - bicep
  - windows
  - electron
---

<p align="center"><img src="media/breachlab-poster.png" alt="BreachLab by speedbrain.ai" width="820"></p>

# BreachLab by speedbrain.ai

**Design it, break it, fix it.** BreachLab is a free Windows desktop app to design Azure and hybrid AI architectures from the company campus to the cloud, attack-simulate them and present them.

| | |
|---|---|
| ⬇ **Download** | [`{{ZIP}}`]({{DOWNLOAD_URL}}) from [GitHub Releases]({{RELEASE_URL}}) · version {{VERSION}} · portable, no installation · [always the latest]({{LATEST_URL}}) |
| ▶ **Try it in the browser** | [Web demo on Hugging Face Spaces]({{SPACE_URL}}) (simulations only) |
| 🎬 **2-minute video** | {{VIDEO_URL}} |
| 🧑‍💻 **Source** | {{REPO_URL}} |
| 🌐 **Website** | {{WEBSITE}} |

## Download and start

The Windows client is published on GitHub only: [{{ZIP}}]({{DOWNLOAD_URL}}) (release page: {{RELEASE_URL}}). This Hugging Face page holds the model card, the web demo and the search model.

1. Download the zip and unpack it.
2. Optional: check the file. In PowerShell, `Get-FileHash .\{{ZIP}}` must show {{SHA256}}.
3. Start `BreachLab-{{VERSION}}-portable.exe`. The exe is not code-signed, so Windows SmartScreen shows "Windows protected your PC" on the first start: **More info → Run anyway**.

Prefer not to run an unsigned download? Build it yourself (needs Git and Node.js 22.12+): `git clone --branch {{TAG}} {{REPO_URL}}.git`, then `npm ci` and `npm start` (or `npm run dist` for the exe). A build of your own carries no download mark, so SmartScreen does not ask.

## What it does

- **Three linked levels**: arc42 architecture (with required chapters), the logical map with containers and connections, and the technical level with a workflow per use case.
- **Security simulation**: traffic and attack paths through your map, breach animation, findings with one-click fixes, chaos mode (human error).
- **Customer-order simulations**: GPU instance from the service catalog, chatbot with company data, ML training with quality gates.
- **AI desk**: one place for every question; a reception hands you to the app guide, the project agent, the architecture consultant or the simulation judge. Works with Anthropic, OpenAI or your own Azure OpenAI deployment (Entra ID, no key stored).
- **Organize view**: sorts the map into a logical left-to-right flow and reduces crossing connections.
- **Infrastructure as code**: Bicep deployment stacks generated from the map, simulated or run with the Azure CLI, plus an Azure connection check.
- **Projects**: KPIs, stakeholders, ADRs, use cases, tabs, Git and GitHub repositories, PowerPoint, mind map and infographic exports. English and German, four themes.

## Models

| Model | Used for | License |
|---|---|---|
| [speed-brain-ai/bge-m3-onnx](https://huggingface.co/speed-brain-ai/bge-m3-onnx) (copy of BAAI/bge-m3, ONNX int8) | multilingual semantic search, runs locally | MIT (BAAI) |
| models of Anthropic, OpenAI or Azure OpenAI | AI desk, project agent, AI validation (optional, your own key or deployment) | terms of the provider |

## License

BreachLab is licensed under the Apache License 2.0. Third-party components and models keep their own licenses (NOTICE and THIRD_PARTY_LICENSES.md are inside the zip on GitHub).

## Citation

```bibtex
@software{loschnig_breachlab,
  author    = {Loschnig, John},
  title     = {BreachLab},
  version   = {{{VERSION}}},
  year      = {2026},
  publisher = {speedbrain},
  license   = {Apache-2.0},
  url       = {{{REPO_URL}}}
}
```
