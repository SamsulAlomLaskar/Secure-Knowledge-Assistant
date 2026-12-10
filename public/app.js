(() => {
  const REQUEST_TIMEOUT_MS = 190_000;
  const TEAM_ORDER = ['general', 'hr', 'finance'];

  const ROLES = {
    hr: {
      label: 'HR',
      title: 'HR workspace',
      blurb: 'Leave, salary bands and the disciplinary process, plus the company-wide policies.',
      teamDocsTitle: 'HR documents',
      suggestions: ['How many days of annual leave do I get?', 'What are the stages of the disciplinary process?'],
    },
    finance: {
      label: 'Finance',
      title: 'Finance workspace',
      blurb: 'Expenses, budget approval and the audit checklist, plus the company-wide policies.',
      teamDocsTitle: 'Finance documents',
      suggestions: ['When can I fly business class?', 'Who must approve a 15,000 USD purchase?'],
    },
    general: {
      label: 'General',
      title: 'Company workspace',
      blurb: 'Company-wide policies available to every employee.',
      teamDocsTitle: '',
      suggestions: ['What are the office hours?', 'How often are laptops replaced?'],
    },
  };

  const byId = (id) => document.getElementById(id);
  const elements = {
    roleTabs: byId('role-tabs'),
    workspaceError: byId('workspace-error'),
    workspace: byId('workspace'),
    workspaceTitle: byId('workspace-title'),
    workspaceBlurb: byId('workspace-blurb'),
    suggestions: byId('suggestions'),
    teamDocsBlock: byId('team-docs-block'),
    teamDocsTitle: byId('team-docs-title'),
    teamDocs: byId('team-docs'),
    sharedDocs: byId('shared-docs'),
    chatToggle: byId('chat-toggle'),
    chatPanel: byId('chat-panel'),
    chatClose: byId('chat-close'),
    chatMessages: byId('chat-messages'),
    chatForm: byId('chat-form'),
    chatInput: byId('chat-input'),
    chatSend: byId('chat-send'),
  };

  let currentRole = 'general';
  let asking = false;

  async function callApi(path, options = {}) {
    try {
      const response = await fetch(path, {
        ...options,
        headers: {
          ...options.headers,
          'X-Team': currentRole,
          'Content-Type': 'application/json',
        },
        credentials: 'omit',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const body = await response.json().catch(() => null);
      return { status: response.status, body };
    } catch {
      return { status: 0, body: null };
    }
  }

  function documentCard(source) {
    const item = document.createElement('li');
    item.className = 'doc-card';
    const title = document.createElement('div');
    title.className = 'doc-title';
    title.textContent = source.title;
    const meta = document.createElement('div');
    meta.className = 'doc-meta';
    meta.textContent = `Version ${source.version} · ${source.date}`;
    item.append(title, meta);
    return item;
  }

  function renderDocuments(list, sources) {
    list.replaceChildren(...sources.map(documentCard));
  }

  function renderSuggestions(role) {
    const chips = ROLES[role].suggestions.map((question) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip';
      chip.textContent = question;
      chip.addEventListener('click', () => {
        openChat();
        askQuestion(question);
      });
      return chip;
    });
    elements.suggestions.replaceChildren(...chips);
  }

  function renderWorkspace(sources) {
    const config = ROLES[currentRole];
    elements.workspaceTitle.textContent = config.title;
    elements.workspaceBlurb.textContent = config.blurb;

    const teamSources = sources.filter((source) => source.team !== 'all');
    elements.teamDocsBlock.hidden = teamSources.length === 0;
    elements.teamDocsTitle.textContent = config.teamDocsTitle;
    renderDocuments(elements.teamDocs, teamSources);
    renderDocuments(
      elements.sharedDocs,
      sources.filter((source) => source.team === 'all'),
    );
    renderSuggestions(currentRole);
  }

  function showWorkspaceError(message) {
    elements.workspaceError.textContent = message;
    elements.workspaceError.hidden = false;
  }

  function clearWorkspaceError() {
    elements.workspaceError.hidden = true;
    elements.workspaceError.textContent = '';
  }

  function resetChat() {
    asking = false;
    closeChat();
    elements.chatMessages.replaceChildren();
    elements.chatInput.value = '';
    elements.chatSend.disabled = false;
    elements.chatInput.disabled = false;
  }

  function updateTabUi() {
    for (const button of elements.roleTabs.querySelectorAll('[data-role]')) {
      const selected = button.dataset.role === currentRole;
      button.setAttribute('aria-selected', selected ? 'true' : 'false');
      button.classList.toggle('role-tab--active', selected);
    }
  }

  async function loadWorkspace() {
    clearWorkspaceError();
    const result = await callApi('/sources');

    if (result.status === 200 && Array.isArray(result.body?.sources)) {
      renderWorkspace(result.body.sources);
      return;
    }
    if (result.status === 401) {
      showWorkspaceError('Could not load documents for this workspace.');
    } else if (result.status === 429) {
      showWorkspaceError('Too many requests. Wait a minute and try again.');
    } else {
      showWorkspaceError('Could not reach the server. Try again.');
    }
  }

  async function selectRole(role) {
    if (!TEAM_ORDER.includes(role) || role === currentRole) {
      return;
    }
    currentRole = role;
    updateTabUi();
    resetChat();
    await loadWorkspace();
  }

  function openChat() {
    elements.chatPanel.hidden = false;
    elements.chatToggle.setAttribute('aria-expanded', 'true');
    elements.chatToggle.setAttribute('aria-label', 'Close assistant chat');
    elements.chatInput.focus();
  }

  function closeChat() {
    elements.chatPanel.hidden = true;
    elements.chatToggle.setAttribute('aria-expanded', 'false');
    elements.chatToggle.setAttribute('aria-label', 'Open assistant chat');
  }

  function toggleChat() {
    if (elements.chatPanel.hidden) {
      openChat();
      return;
    }
    closeChat();
  }

  function addMessage(text, ...classes) {
    const message = document.createElement('div');
    message.className = ['message', ...classes].join(' ');
    message.textContent = text;
    elements.chatMessages.append(message);
    elements.chatMessages.scrollTop = elements.chatMessages.scrollHeight;
    return message;
  }

  function addCitations(message, citations) {
    if (!Array.isArray(citations) || citations.length === 0) {
      return;
    }
    const list = document.createElement('ul');
    list.className = 'citations';
    citations.forEach((citation) => {
      const item = document.createElement('li');
      item.textContent = `${citation.title} · ${citation.section_path} · v${citation.version} · ${citation.date}`;
      list.append(item);
    });
    message.append(list);
  }

  function setAsking(value) {
    asking = value;
    elements.chatSend.disabled = value;
    elements.chatInput.disabled = value;
  }

  async function askQuestion(question) {
    if (asking) {
      return;
    }
    addMessage(question, 'user');
    const pending = addMessage('Thinking…', 'assistant', 'pending');
    setAsking(true);

    const result = await callApi('/ask', { method: 'POST', body: JSON.stringify({ question }) });
    pending.remove();
    setAsking(false);

    if (result.status === 200 && typeof result.body?.answer === 'string') {
      const refused = result.body.status !== 'answered';
      const message = addMessage(result.body.answer, 'assistant', ...(refused ? ['refusal'] : []));
      addCitations(message, result.body.citations);
    } else if (result.status === 401) {
      addMessage('Could not verify your workspace. Switch tabs and try again.', 'error');
    } else if (result.status === 400) {
      addMessage('Please ask a question of 1 to 500 characters.', 'error');
    } else if (result.status === 429) {
      addMessage('Too many requests. Wait a minute and try again.', 'error');
    } else {
      addMessage('The assistant could not answer right now. Try again.', 'error');
    }
    elements.chatInput.focus();
  }

  elements.roleTabs.addEventListener('click', (event) => {
    const button = event.target.closest('[data-role]');
    if (!button) {
      return;
    }
    void selectRole(button.dataset.role);
  });

  elements.chatToggle.addEventListener('click', toggleChat);
  elements.chatClose.addEventListener('click', closeChat);
  elements.chatForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const question = elements.chatInput.value.trim();
    if (question === '') {
      return;
    }
    elements.chatInput.value = '';
    askQuestion(question);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !elements.chatPanel.hidden) {
      closeChat();
      elements.chatToggle.focus();
    }
  });

  updateTabUi();
  void loadWorkspace();
})();