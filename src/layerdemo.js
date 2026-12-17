// Layer demos: the hybrid RAG chatbot blueprint with every ArchiMate and every C4 layer filled in.
// Two templates (Templates menu, group "Layer demos"): one opens in ArchiMate, one in C4; both carry
// both notations, so switching the notation in the Project tab shows the same solution in the other view.
// A few gaps are left in on purpose, so the layer check has something to find (see the descriptions).
'use strict';

(function () {
  const SC = window.Scenarios;
  if (!SC) return;
  const el = (id, layer, type, name, x, y, desc, tech, url) => ({ id, layer, type, name, desc: desc || '', tech: tech || '', x, y, url: url || '' });
  const GH = 'https://github.com/your-org/ops-assistant/blob/main/';   // example repository of the demo
  let n = 0;
  const rel = (from, to, kind, label) => ({ id: 'xr' + (++n), from, to, kind, label: label || '' });
  const link = (from, to, kind) => ({ id: 'xk' + (++n), from, to, kind });

  function archimate() {
    const S = 'am-strategy', B = 'am-business', A = 'am-application';
    const nodes = [
      // Strategy & Motivation
      el('xa-stake', S, 'am-stakeholder', 'Operations employees', -520, 0, 'About 300 people who follow internal procedures every day.'),
      el('xa-driver', S, 'am-driver', 'Too much time spent searching procedures', -260, 0),
      el('xa-assess', S, 'am-assessment', 'Answers today depend on a few experts', 0, 0),
      el('xa-goal', S, 'am-goal', 'Find the valid procedure in seconds', 260, 0),
      el('xa-outcome', S, 'am-outcome', 'Fewer escalations to experts', 520, 0),
      el('xa-principle', S, 'am-principle', 'Answer only from documents the user may read', -520, 170),
      el('xa-constraint', S, 'am-constraint', 'Data stays in the EU (GDPR)', -260, 170),
      el('xa-req', S, 'am-requirement', 'Every answer cites an approved document', 0, 170),
      el('xa-req2', S, 'am-requirement', 'Unknown questions get "no answer found"', 260, 170),
      el('xa-capk', S, 'am-capability', 'Knowledge self-service', -130, 340),
      el('xa-capg', S, 'am-capability', 'Document governance', 260, 340),
      el('xa-vs', S, 'am-valuestream', 'Resolve an operations question', -130, 480),
      el('xa-res', S, 'am-resource', 'Approved document library', 260, 480),
      // Business
      el('xa-emp', B, 'am-bactor', 'Operations employee', -520, 0),
      el('xa-km', B, 'am-bactor', 'Knowledge manager', -520, 360),
      el('xa-sme', B, 'am-brole', 'Subject-matter expert', 520, 360),
      el('xa-teamsif', B, 'am-binterface', 'Teams chat', -260, -150),
      el('xa-webif', B, 'am-binterface', 'Web chat', 0, -150),
      el('xa-svc', B, 'am-bservice', 'Answer operations questions', -260, 0),
      el('xa-ev', B, 'am-bevent', 'Question asked', 0, 0),
      el('xa-handle', B, 'am-bprocess', 'Handle an operations question', 260, 0),
      el('xa-escal', B, 'am-bprocess', 'Escalate to an expert', 520, 180, 'Gap on purpose: no application supports it yet.'),
      el('xa-publish', B, 'am-bprocess', 'Publish and approve documents', -260, 360),
      el('xa-improve', B, 'am-bprocess', 'Improve answer quality', 0, 360),
      el('xa-proc', B, 'am-bobject', 'Operating procedure', -260, 180),
      el('xa-conv', B, 'am-bobject', 'Chat conversation', 260, 180),
      // Application
      el('xa-bot', A, 'am-acomponent', 'Teams bot', -520, 0),
      el('xa-webui', A, 'am-acomponent', 'Web chat UI', -520, 170),
      el('xa-botch', A, 'am-ainterface', 'Bot channel', -780, 0),
      el('xa-backend', A, 'am-acomponent', 'Chat backend (orchestrator)', -200, 85),
      el('xa-chatapi', A, 'am-aservice', 'Chat API', -200, -90),
      el('xa-retr', A, 'am-acomponent', 'Retrieval service', 120, 0),
      el('xa-searchapi', A, 'am-aservice', 'Search API', 120, -170),
      el('xa-llm', A, 'am-acomponent', 'LLM gateway', 120, 170),
      el('xa-ingest', A, 'am-acomponent', 'Ingestion pipeline', 440, 0),
      el('xa-report', A, 'am-acomponent', 'Usage reporting', -200, 340, 'Gap on purpose: runs on Log Analytics, which has no network path to the backend.'),
      el('xa-feedback', A, 'am-acomponent', 'Feedback service', 120, 340, 'Gap on purpose: not deployed on Azure yet.'),
      el('xa-chunks', A, 'am-dataobject', 'Document chunks + embeddings', 440, 170),
      el('xa-history', A, 'am-dataobject', 'Chat history', -200, 470),
      el('xa-srcdocs', A, 'am-dataobject', 'Source documents', 440, -170)
    ];
    const edges = [
      rel('xa-stake', 'xa-driver', 'association'), rel('xa-driver', 'xa-goal', 'influence'), rel('xa-assess', 'xa-goal', 'influence'), rel('xa-outcome', 'xa-goal', 'realization'),
      rel('xa-req', 'xa-goal', 'realization'), rel('xa-req2', 'xa-goal', 'realization'), rel('xa-principle', 'xa-req', 'realization'), rel('xa-constraint', 'xa-req', 'influence'),
      rel('xa-capk', 'xa-req', 'realization'), rel('xa-capg', 'xa-req2', 'realization'), rel('xa-capk', 'xa-vs', 'serving'), rel('xa-res', 'xa-capg', 'assignment'),
      rel('xa-svc', 'xa-emp', 'serving'), rel('xa-teamsif', 'xa-svc', 'assignment'), rel('xa-webif', 'xa-svc', 'assignment'),
      rel('xa-ev', 'xa-handle', 'triggering'), rel('xa-handle', 'xa-svc', 'realization'), rel('xa-handle', 'xa-escal', 'triggering'),
      rel('xa-handle', 'xa-proc', 'access'), rel('xa-handle', 'xa-conv', 'access'), rel('xa-km', 'xa-publish', 'assignment'), rel('xa-km', 'xa-improve', 'assignment'),
      rel('xa-sme', 'xa-escal', 'assignment'), rel('xa-publish', 'xa-proc', 'access'), rel('xa-improve', 'xa-conv', 'access'),
      rel('xa-bot', 'xa-botch', 'composition'), rel('xa-bot', 'xa-backend', 'flow', 'question'), rel('xa-webui', 'xa-backend', 'flow', 'question'),
      rel('xa-backend', 'xa-chatapi', 'realization'), rel('xa-retr', 'xa-searchapi', 'realization'), rel('xa-backend', 'xa-retr', 'flow', 'retrieve'),
      rel('xa-backend', 'xa-llm', 'flow', 'prompt'), rel('xa-backend', 'xa-history', 'access'), rel('xa-retr', 'xa-chunks', 'access'),
      rel('xa-ingest', 'xa-srcdocs', 'access'), rel('xa-ingest', 'xa-chunks', 'access'), rel('xa-backend', 'xa-report', 'flow', 'usage events'),
      rel('xa-feedback', 'xa-backend', 'flow', 'ratings'), rel('xa-report', 'xa-history', 'access')
    ];
    const links = [
      link('xa-capk', 'xa-svc', 'realization'), link('xa-capk', 'xa-handle', 'realization'), link('xa-capg', 'xa-publish', 'realization'), link('xa-vs', 'xa-handle', 'realization'),
      link('xa-teamsif', 'xa-bot', 'serving'), link('xa-webif', 'xa-webui', 'serving'), link('xa-svc', 'xa-chatapi', 'serving'), link('xa-svc', 'xa-searchapi', 'serving'),
      link('xa-handle', 'xa-backend', 'serving'), link('xa-handle', 'xa-retr', 'serving'), link('xa-handle', 'xa-llm', 'serving'), link('xa-publish', 'xa-ingest', 'serving'),
      link('xa-improve', 'xa-report', 'serving'), link('xa-improve', 'xa-feedback', 'serving'), link('xa-proc', 'xa-chunks', 'realization'), link('xa-proc', 'xa-srcdocs', 'realization'),
      link('xa-conv', 'xa-history', 'realization'),
      // application -> Azure map
      link('xa-bot', 'teams', 'realization'), link('xa-bot', 'fd', 'realization'), link('xa-webui', 'app', 'realization'), link('xa-backend', 'app', 'realization'),
      link('xa-retr', 'search', 'realization'), link('xa-llm', 'apim', 'realization'), link('xa-llm', 'foundry', 'realization'), link('xa-ingest', 'adf', 'realization'),
      link('xa-ingest', 'docint', 'realization'), link('xa-chunks', 'search', 'realization'), link('xa-history', 'cosmos', 'realization'), link('xa-srcdocs', 'storage', 'realization'),
      link('xa-srcdocs', 'sp', 'realization'), link('xa-report', 'law', 'realization')
    ];
    return { nodes, edges, links };
  }

  function c4() {
    const X = 'c4-context', K = 'c4-container', M = 'c4-component', Q = 'c4-code';
    const nodes = [
      // Context
      el('xc-emp', X, 'c4-person', 'Operations employee', -420, -60, 'Asks how to do things right.'),
      el('xc-km', X, 'c4-person', 'Knowledge manager', -420, 240, 'Publishes and approves documents.'),
      el('xc-sys', X, 'c4-system', 'Ops Assistant', 0, 90, 'Answers questions from approved internal documents.'),
      el('xc-teams', X, 'c4-extsystem', 'Microsoft Teams', 0, -150, 'Chat channel for employees.'),
      el('xc-sp', X, 'c4-extsystem', 'SharePoint Online', 420, -60, 'Approved document library.'),
      el('xc-sql', X, 'c4-extsystem', 'Campus SQL Server', 420, 240, 'Procedure metadata in the datacenter.'),
      // Containers (inside Ops Assistant)
      el('xc-spa', K, 'c4-spa', 'Web chat', -560, -120, 'Chat in the browser with single sign-on.', 'TypeScript, React'),
      el('xc-backend', K, 'c4-api', 'Bot backend', -260, 0, 'Orchestrates retrieval, prompt and answer.', 'Python, FastAPI'),
      el('xc-gw', K, 'c4-api', 'LLM gateway', 40, -120, 'Token limits, keyless auth, chargeback.', 'API Management'),
      el('xc-model', K, 'c4-aimodel', 'Chat model', 340, -120, 'Data Zone EU deployment.', 'Foundry'),
      el('xc-index', K, 'c4-database', 'Search index', 40, 120, 'Chunks, embeddings and ACLs.', 'Azure AI Search'),
      el('xc-history', K, 'c4-database', 'Chat history', -260, 240, 'Conversations per user, 60 days.', 'Cosmos DB'),
      el('xc-docs', K, 'c4-storage', 'Document store', 340, 240, 'Copies of approved PDF and Word files.', 'Blob storage'),
      el('xc-ingest', K, 'c4-worker', 'Ingestion worker', 340, 120, 'Crawls, chunks and embeds documents.', 'Data Factory, Document Intelligence'),
      el('xc-feedback', K, 'c4-function', 'Feedback function', -560, 240, 'Gap on purpose: not deployed on Azure yet.', 'Functions'),
      // Components (inside Bot backend and Ingestion worker)
      el('xc-teamsad', M, 'c4-gateway', 'Teams adapter', -560, -120, 'Bot Framework activities in and out.', 'Bot Framework SDK'),
      el('xc-ctrl', M, 'c4-controller', 'Chat controller', -560, 60, 'REST endpoint /chat.', 'FastAPI'),
      el('xc-conv', M, 'c4-service', 'Conversation service', -260, 0, 'Runs one question end to end.'),
      el('xc-retr', M, 'c4-repository', 'Retriever', 40, -120, 'Hybrid search with security trimming.', 'azure-search-documents'),
      el('xc-prompt', M, 'c4-component', 'Prompt builder', 40, 60, 'Grounded prompt with citations.'),
      el('xc-client', M, 'c4-gateway', 'Model client', 40, 240, 'Calls the LLM gateway with a managed identity.', 'openai SDK'),
      el('xc-hrepo', M, 'c4-repository', 'History repository', -260, 240, 'Reads and writes conversations.', 'azure-cosmos'),
      el('xc-crawler', M, 'c4-component', 'Document crawler', 420, -120, 'Finds new and changed documents.'),
      el('xc-chunker', M, 'c4-service', 'Chunker + embedder', 420, 120, 'Gap on purpose: calls the Model client of the Bot backend directly.'),
      // Code (inside the components of the Bot backend)
      el('xc-k-router', Q, 'c4-method', 'chat_router', -620, -60, 'POST /chat endpoint.', 'FastAPI', GH + 'backend/app/api/chat.py'),
      el('xc-k-teams', Q, 'c4-class', 'TeamsActivityHandler', -620, 140, 'Gap on purpose: no repository link yet.', 'Bot Framework SDK'),
      el('xc-k-conv', Q, 'c4-class', 'ConversationService', -320, 40, 'Runs one question end to end.', 'Python', GH + 'backend/app/services/conversation.py'),
      el('xc-k-retr', Q, 'c4-class', 'HybridRetriever', -20, -140, 'Vector + keyword search with security trimming.', 'Python', GH + 'backend/app/retrieval/hybrid.py'),
      el('xc-k-prompts', Q, 'c4-module', 'prompts', -20, 20, 'Grounded prompt templates with citations.', 'Jinja2', GH + 'backend/app/prompts'),
      el('xc-k-llm', Q, 'c4-interface', 'LlmClient', -20, 180, 'Port for chat completions and embeddings.', 'Python Protocol', GH + 'backend/app/ports/llm.py'),
      el('xc-k-foundry', Q, 'c4-class', 'FoundryClient', 280, 180, 'Calls the LLM gateway with a managed identity.', 'openai SDK', GH + 'backend/app/adapters/foundry.py'),
      el('xc-k-hist', Q, 'c4-class', 'CosmosHistoryRepo', -320, 300, 'Reads and writes conversations.', 'azure-cosmos', GH + 'backend/app/adapters/cosmos_history.py'),
      el('xc-k-table', Q, 'c4-table', 'Conversation', -20, 340, 'Partition key: userId; TTL 60 days.', 'Pydantic', GH + 'backend/app/models/conversation.py'),
      el('xc-k-test', Q, 'c4-test', 'test_conversation', -620, 340, 'Answers cite sources; unknown questions say so.', 'pytest', GH + 'backend/tests/test_conversation.py')
    ];
    const edges = [
      rel('xc-emp', 'xc-teams', 'uses', 'asks in Teams'), rel('xc-teams', 'xc-sys', 'uses', 'bot messages'), rel('xc-emp', 'xc-sys', 'uses', 'web chat'),
      rel('xc-km', 'xc-sp', 'uses', 'publishes'), rel('xc-sys', 'xc-sp', 'reads', 'indexes documents'), rel('xc-sys', 'xc-sql', 'reads', 'procedure metadata'),
      rel('xc-spa', 'xc-backend', 'uses', 'HTTPS / JSON'), rel('xc-backend', 'xc-gw', 'uses', 'chat completions'), rel('xc-gw', 'xc-model', 'uses'),
      rel('xc-backend', 'xc-index', 'reads', 'hybrid search'), rel('xc-backend', 'xc-history', 'reads'), rel('xc-ingest', 'xc-docs', 'reads'),
      rel('xc-ingest', 'xc-index', 'reads', 'writes chunks'), rel('xc-feedback', 'xc-history', 'reads', 'stores ratings'),
      rel('xc-teamsad', 'xc-conv', 'uses'), rel('xc-ctrl', 'xc-conv', 'uses'), rel('xc-conv', 'xc-retr', 'uses'), rel('xc-conv', 'xc-prompt', 'uses'),
      rel('xc-conv', 'xc-client', 'uses'), rel('xc-conv', 'xc-hrepo', 'uses'), rel('xc-crawler', 'xc-chunker', 'async', 'new documents'),
      rel('xc-chunker', 'xc-client', 'uses', 'embeddings'),
      rel('xc-k-router', 'xc-k-conv', 'uses'), rel('xc-k-teams', 'xc-k-conv', 'uses'), rel('xc-k-conv', 'xc-k-retr', 'uses'), rel('xc-k-conv', 'xc-k-prompts', 'uses'),
      rel('xc-k-conv', 'xc-k-llm', 'uses'), rel('xc-k-foundry', 'xc-k-llm', 'implements'), rel('xc-k-conv', 'xc-k-hist', 'uses'), rel('xc-k-hist', 'xc-k-table', 'reads'),
      rel('xc-k-test', 'xc-k-conv', 'tests')
    ];
    const links = [
      ...['xc-spa', 'xc-backend', 'xc-gw', 'xc-model', 'xc-index', 'xc-history', 'xc-docs', 'xc-ingest', 'xc-feedback'].map(id => link('xc-sys', id, 'contains')),
      ...['xc-teamsad', 'xc-ctrl', 'xc-conv', 'xc-retr', 'xc-prompt', 'xc-client', 'xc-hrepo'].map(id => link('xc-backend', id, 'contains')),
      link('xc-ingest', 'xc-crawler', 'contains'), link('xc-ingest', 'xc-chunker', 'contains'),
      // components -> code
      link('xc-ctrl', 'xc-k-router', 'contains'), link('xc-teamsad', 'xc-k-teams', 'contains'), link('xc-conv', 'xc-k-conv', 'contains'), link('xc-conv', 'xc-k-test', 'contains'),
      link('xc-retr', 'xc-k-retr', 'contains'), link('xc-prompt', 'xc-k-prompts', 'contains'), link('xc-client', 'xc-k-llm', 'contains'), link('xc-client', 'xc-k-foundry', 'contains'),
      link('xc-hrepo', 'xc-k-hist', 'contains'), link('xc-hrepo', 'xc-k-table', 'contains'),
      // containers -> Azure map
      link('xc-spa', 'app', 'deployed'), link('xc-backend', 'app', 'deployed'), link('xc-gw', 'apim', 'deployed'), link('xc-model', 'foundry', 'deployed'),
      link('xc-index', 'search', 'deployed'), link('xc-history', 'cosmos', 'deployed'), link('xc-docs', 'storage', 'deployed'), link('xc-ingest', 'adf', 'deployed'),
      link('xc-ingest', 'docint', 'deployed')
    ];
    return { nodes, edges, links };
  }

  // business case and Scrum of the demo (Business view, key B): cost points, groups, benefits, sprints and backlog.
  // Dates are relative to today, so the last sprint is always running. Prices are examples, not quotes.
  function econ(nt) {
    const t = new Date(), pad = x => String(x).padStart(2, '0');
    const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const day = k => { const d = new Date(t.getFullYear(), t.getMonth(), t.getDate()); d.setDate(d.getDate() + k); return d; };
    const s0 = day(-4 * 14 - 3);   // sprint 1 started 59 days ago; sprint 5 runs since 3 days
    const start = new Date(s0.getFullYear(), s0.getMonth(), 1);
    const o = id => (nt === 'archimate' ? ({ 'xc-backend': 'xa-backend', 'xc-gw': 'xa-llm', 'xc-ingest': 'xa-ingest', 'xc-spa': 'xa-webui', 'xc-retr': 'xa-retr', 'xc-history': 'xa-history', 'xc-feedback': 'xa-feedback', 'xc-crawler': 'xa-ingest', 'xc-prompt': 'xa-backend', 'xc-teamsad': 'xa-bot' }[id] || id) : id);
    const sprints = [0, 1, 2, 3, 4].map(k => ({ id: 's' + (k + 1), name: 'Sprint ' + (k + 1), start: iso(day(-4 * 14 - 3 + k * 14)), days: 14 }));
    let i = 0;
    const it = (title, points, sprint, status, doneDay, links, type) => ({ id: 'i' + (++i), title, type: type || 'story', points, status, sprint: sprint ? 's' + sprint : null, done: status === 'done' ? iso(day(-4 * 14 - 3 + (sprint - 1) * 14 + doneDay)) : null, links: links.map(id => ({ id: o(id), chain: true })) });
    const items = [
      it('Teams bot answers a first question (walking skeleton)', 8, 1, 'done', 9, ['xc-backend', 'xc-teamsad']),
      it('Infrastructure as code for App Service and API Management', 5, 1, 'done', 5, ['app', 'apim'], 'task'),
      it('Ingest SharePoint documents into the search index', 8, 1, 'done', 12, ['xc-ingest', 'search']),
      it('Hybrid retrieval with citations', 8, 2, 'done', 8, ['xc-retr']),
      it('Chat history in Cosmos DB', 5, 2, 'done', 6, ['xc-history', 'cosmos']),
      it('Private endpoints for AI Search and Foundry', 5, 2, 'done', 12, ['search', 'foundry'], 'task'),
      it('Web chat UI', 8, 3, 'done', 10, ['xc-spa']),
      it('Token limits per user in the LLM gateway', 5, 3, 'done', 6, ['xc-gw', 'apim']),
      it('Campus SQL Server through the self-hosted integration runtime', 8, 3, 'done', 12, ['xc-ingest', 'adf']),
      it('Answer only from documents the user may read', 13, 4, 'done', 11, ['xc-retr']),
      it('Prompt builder with the system rules', 3, 4, 'done', 4, ['xc-prompt']),
      it('Load test with 300 users', 5, 4, 'done', 13, ['xc-backend'], 'task'),
      it('Document crawler for file shares', 8, 5, 'done', 1, ['xc-crawler', 'files']),
      it('Feedback buttons and Feedback function', 5, 5, 'doing', 0, ['xc-feedback']),
      it('Usage dashboard for knowledge managers', 5, 5, 'todo', 0, ['xc-backend']),
      it('Front Door + WAF in front of the web chat', 5, 5, 'todo', 0, ['fd', 'xc-spa'], 'task'),
      it('Escalation to a subject-matter expert', 8, null, 'todo', 0, ['xc-backend']),
      it('Multilingual answers (DE / EN / UK)', 8, null, 'todo', 0, ['xc-prompt', 'xc-gw']),
      it('Fix the findings of the penetration test', 5, null, 'todo', 0, ['fd', 'apim'], 'bug'),
      it('Admin UI for approved documents', 8, null, 'todo', 0, ['xc-spa', 'storage']),
      it('Monitoring and alerts', 5, null, 'todo', 0, ['app', 'apim', 'foundry'], 'task'),
      it('Disaster recovery runbook', 3, null, 'todo', 0, ['cosmos', 'search'], 'task'),
      it('Accessibility review of the web chat', 3, null, 'todo', 0, ['xc-spa']),
      it('Evaluate answer quality with a golden question set', 8, null, 'todo', 0, ['xc-retr', 'xc-gw']),
      it('Publish the Teams app in the company store', 2, null, 'todo', 0, ['xc-teamsad'], 'task'),
      it('Budgets and cost alerts', 2, null, 'todo', 0, ['foundry'], 'task'),
      it('User training material', 3, null, 'todo', 0, [], 'task'),
      it('Hypercare after go-live', 5, null, 'todo', 0, ['xc-backend'], 'task')
    ];
    const P = (id, name, role, rate, unit, fte) => ({ id, name, role, rate, unit, fte });
    return {
      currency: 'EUR', start: `${start.getFullYear()}-${pad(start.getMonth() + 1)}`, horizon: 36, discount: 5,
      plan: { goLive: 'auto', fixedGoLive: 6, sprintWeeks: 2, velocity: 0, overhead: 6, effort: 120, hoursPerMonth: 160, daysPerMonth: 20 },
      costs: [
        { id: 'c1', target: 'app', name: 'App Service plan P1v3', type: 'fixed', amount: 140, unit: 'month', start: 'plan' },
        { id: 'c2', target: 'apim', name: 'API Management Standard v2', type: 'fixed', amount: 650, unit: 'month', start: 'plan' },
        { id: 'c3', target: 'search', name: 'AI Search S1', type: 'fixed', amount: 230, unit: 'month', start: 'plan' },
        { id: 'c4', target: 'cosmos', name: 'Cosmos DB (autoscale)', type: 'fixed', amount: 0.12, unit: 'hour', start: 'plan' },
        { id: 'c5', target: 'foundry', name: 'Chat model tokens', type: 'tokens', start: 'golive', growth: 4, tokens: { requests: 1500, tin: 3500, tout: 450, priceIn: 2.5, priceOut: 10 } },
        { id: 'c6', target: 'foundry', name: 'Embeddings for the index', type: 'tokens', start: 'plan', months: 3, tokens: { requests: 4000, tin: 800, tout: 0, priceIn: 0.12, priceOut: 0 } },
        { id: 'c7', target: 'docint', name: 'Document Intelligence pages', type: 'fixed', amount: 3.5, unit: 'day', qty: 22, start: 'plan' },
        { id: 'c8', target: 'storage', name: 'Storage', type: 'fixed', amount: 40, unit: 'month', start: 'plan' },
        { id: 'c9', target: 'fd', name: 'Front Door Premium + WAF', type: 'fixed', amount: 330, unit: 'month', start: 'golive' },
        { id: 'c10', target: '', name: 'Penetration test before go-live', type: 'fixed', amount: 12000, unit: 'once', start: 'golive' },
        { id: 'c11', target: o('xc-teamsad'), name: 'Teams app review and rollout', type: 'fixed', amount: 6000, unit: 'once', start: 'golive' }
      ],
      groups: [
        { id: 'g1', name: 'Delivery team', phase: 'build', objects: ['xc-backend', 'xc-gw', 'xc-ingest', 'xc-spa'].map(o), people: [P('p1', 'Product owner', 'Product owner', 9500, 'month', 50), P('p2', 'Scrum master', 'Scrum master', 9000, 'month', 30), P('p3', 'Developer 1', 'Developer', 95, 'hour', 100), P('p4', 'Developer 2', 'Developer', 95, 'hour', 100), P('p5', 'Data engineer', 'Data engineer', 780, 'day', 100)] },
        { id: 'g2', name: 'Operations', phase: 'run', objects: ['app', 'apim', 'search', 'cosmos', 'foundry'], people: [P('p1', 'Cloud operations', 'Cloud engineer', 8500, 'month', 40), P('p2', 'Knowledge manager', 'Content', 7000, 'month', 30)] }
      ],
      benefits: [
        { id: 'b1', name: 'Less time searching procedures (300 people × 20 min a week)', target: o('xc-backend'), amount: 23800, unit: 'month', start: 'golive', ramp: 4 },
        { id: 'b2', name: 'Fewer escalations to experts', target: '', amount: 6000, unit: 'month', start: 'golive', ramp: 6 },
        { id: 'b3', name: 'Faster onboarding of new employees', target: '', amount: 2000, unit: 'month', start: 'golive', ramp: 6 }
      ],
      backlog: { sprints, items }
    };
  }

  function build(nt) {
    const m = SC.get('hybrid-chatbot');
    const a = archimate(), c = c4();
    m.lx = { nodes: a.nodes.concat(c.nodes), edges: a.edges.concat(c.edges), links: a.links.concat(c.links) };
    m.econ = econ(nt);
    return m;
  }
  const gaps = {
    archimate: 'Gaps left in on purpose: "Escalate to an expert" has no application, the Feedback service is not deployed, and Usage reporting runs on Log Analytics without a network path to the backend.',
    c4: 'Gaps left in on purpose: the Feedback function is not deployed, the Chunker calls the Model client of another container although the two containers have no relationship, and one class has no repository link.'
  };
  SC.SCENARIOS.push(
    { id: 'layers-archimate', group: 'Layer demos', notation: 'archimate', name: 'Layer demo: ArchiMate (hybrid RAG chatbot)', description: 'The hybrid RAG chatbot with all ArchiMate layers filled in: Strategy & Motivation, Business and Application above the Azure map (Technology), linked from top to bottom. Drill down with right-click or Alt+↓. Business case, people and Scrum backlog with burn-down: key B. ' + gaps.archimate, build: () => build('archimate') },
    { id: 'layers-c4', group: 'Layer demos', notation: 'c4', name: 'Layer demo: C4 (hybrid RAG chatbot)', description: 'The hybrid RAG chatbot in the C4 model: system context, containers, components and code (with repository links) above the Azure map (Deployment). Drill down with right-click or Alt+↓. Business case, people and Scrum backlog with burn-down: key B. ' + gaps.c4, build: () => build('c4') }
  );
})();
