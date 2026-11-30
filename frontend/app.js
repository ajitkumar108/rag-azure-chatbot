
// RAG Workspace frontend
// Existing Spring Boot endpoints remain unchanged:
// POST   /api/documents
// DELETE /api/documents?source=
// POST   /api/chat/stream

const API = window.APP_CONFIG.API_BASE;
const $ = (selector) => document.querySelector(selector);

const SESSIONS_KEY = 'rag-chat-sessions';
const ACTIVE_SESSION_KEY = 'rag-active-session';
const THEME_KEY = 'rag-theme';
const DOCS_KEY = 'docs';

let sessions = loadSessions();
let currentSessionId = localStorage.getItem(ACTIVE_SESSION_KEY);
let history = [];
let isUploading = false;
let isAsking = false;

/* ---------------- Storage helpers ---------------- */

function loadSessions() {
  try {
    const saved = JSON.parse(localStorage.getItem(SESSIONS_KEY) || '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

function saveSessions() {
  localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions));
}

function loadDocs() {
  try {
    return JSON.parse(localStorage.getItem(DOCS_KEY) || '[]');
  } catch {
    return [];
  }
}

function saveDocs(docs) {
  localStorage.setItem(DOCS_KEY, JSON.stringify(docs));
}

function createId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function getCurrentSession() {
  return sessions.find((s) => s.id === currentSessionId);
}

function createSession() {
  const session = {
    id: createId(),
    title: 'New conversation',
    updatedAt: Date.now(),
    messages: []
  };

  sessions.unshift(session);
  currentSessionId = session.id;
  localStorage.setItem(ACTIVE_SESSION_KEY, currentSessionId);
  history = [];

  saveSessions();
  renderSessions();
  renderCurrentSession();

  return session;
}

function saveCurrentSession() {
  const session = getCurrentSession();
  if (!session) return;

  session.messages = history;
  session.updatedAt = Date.now();

  saveSessions();
  renderSessions();
}

function updateSessionTitle(question) {
  const session = getCurrentSession();
  if (!session || session.messages.length > 1) return;

  session.title = question.length > 35
    ? question.slice(0, 35) + '...'
    : question;

  saveSessions();
}

/* ---------------- General helpers ---------------- */

async function errorText(res) {
  try {
    const body = await res.json();
    return body.error || body.message || res.statusText;
  } catch {
    return res.statusText || 'Request failed';
  }
}

function networkMessage() {
  return 'Cannot reach the backend at ' + API + '. Is it running?';
}

function setUploadStatus(message, isError = false) {
  const status = $('#upload-status');
  status.textContent = message;
  status.classList.toggle('error-status', isError);
}

function updateDocumentStatus() {
  const docs = loadDocs();
  const total = docs.length;
  const status = $('#document-status');

  status.textContent = total === 0
    ? 'No documents uploaded'
    : total + (total === 1 ? ' document indexed' : ' documents indexed');
}

/* ---------------- Theme ---------------- */

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('#theme-icon').textContent = theme === 'dark' ? '☀' : '☾';

  $('#theme-toggle').title =
    theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';

  localStorage.setItem(THEME_KEY, theme);
}

function initializeTheme() {
  const savedTheme = localStorage.getItem(THEME_KEY) || 'light';
  applyTheme(savedTheme);
}

$('#theme-toggle').addEventListener('click', () => {
  const current = document.documentElement.dataset.theme || 'light';
  applyTheme(current === 'light' ? 'dark' : 'light');
});

/* ---------------- Session sidebar ---------------- */

function renderSessions() {
  const container = $('#sessions');
  container.replaceChildren();

  const sorted = [...sessions].sort((a, b) => b.updatedAt - a.updatedAt);

  for (const session of sorted) {
    const item = document.createElement('div');
    item.className = 'session-item' +
      (session.id === currentSessionId ? ' active' : '');

    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'session-open';
    open.style.cssText =
      'display:flex;align-items:center;gap:9px;flex:1;min-width:0;' +
      'border:0;background:transparent;padding:0;text-align:left;color:inherit;';

    const icon = document.createElement('span');
    icon.className = 'session-icon';
    icon.textContent = '▤';

    const title = document.createElement('span');
    title.className = 'session-title';
    title.textContent = session.title || 'New conversation';

    open.append(icon, title);

    open.addEventListener('click', () => {
      currentSessionId = session.id;
      localStorage.setItem(ACTIVE_SESSION_KEY, currentSessionId);

      const selected = getCurrentSession();
      history = selected ? [...selected.messages] : [];

      renderSessions();
      renderCurrentSession();
    });

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'session-delete';
    remove.textContent = '×';
    remove.title = 'Delete conversation';
    remove.setAttribute('aria-label', 'Delete conversation');

    remove.addEventListener('click', (event) => {
      event.stopPropagation();

      sessions = sessions.filter((s) => s.id !== session.id);

      if (currentSessionId === session.id) {
        if (sessions.length > 0) {
          currentSessionId = sessions[0].id;
          history = [...sessions[0].messages];
        } else {
          currentSessionId = null;
          history = [];
        }
      }

      if (currentSessionId) {
        localStorage.setItem(ACTIVE_SESSION_KEY, currentSessionId);
      } else {
        localStorage.removeItem(ACTIVE_SESSION_KEY);
      }

      saveSessions();

      if (!currentSessionId) {
        createSession();
      } else {
        renderSessions();
        renderCurrentSession();
      }
    });

    item.append(open, remove);
    container.append(item);
  }
}

/* ---------------- Chat rendering ---------------- */

function scrollDown() {
  const messages = $('#messages');
  messages.scrollTop = messages.scrollHeight;
}

function createWelcome() {
  const welcome = document.createElement('div');
  welcome.className = 'welcome intro';

  const icon = document.createElement('div');
  icon.className = 'welcome-icon';
  icon.textContent = '✦';

  const eyebrow = document.createElement('p');
  eyebrow.className = 'eyebrow';
  eyebrow.textContent = 'YOUR DOCUMENTS, UNDERSTOOD';

  const heading = document.createElement('h2');
  heading.textContent = 'What would you like to know?';

  const description = document.createElement('p');
  description.className = 'welcome-description';
  description.textContent =
    "Upload your documents and ask questions. I'll retrieve relevant " +
    'information and provide answers with source references.';

  const suggestions = document.createElement('div');
  suggestions.className = 'suggestions';

  const questions = [
    ['↗', 'Summarize my documents',
      'Summarize the key points in my documents.'],
    ['⌕', 'Find important topics',
      'What are the most important topics in the documents?'],
    ['✧', 'Explain key concepts',
      'Explain the main concepts in simple language.']
  ];

  for (const [symbol, label, question] of questions) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'suggestion';
    button.dataset.question = question;

    const mark = document.createElement('span');
    mark.textContent = symbol;

    button.append(mark, document.createTextNode(label));
    suggestions.append(button);
  }

  welcome.append(icon, eyebrow, heading, description, suggestions);
  return welcome;
}

function renderSources(wrap, sources) {
  if (!Array.isArray(sources) || sources.length === 0) return;

  const details = document.createElement('details');
  details.className = 'sources';

  const summary = document.createElement('summary');
  summary.textContent = 'Sources (' + sources.length + ')';
  details.append(summary);

  for (const source of sources) {
    const item = document.createElement('div');
    item.className = 'source';

    const title = document.createElement('span');
    title.className = 'src-name';
    title.textContent =
      '[' + source.index + '] ' + (source.source || 'Document');

    const snippet = document.createElement('p');
    snippet.textContent = source.snippet || '';

    item.append(title, snippet);
    details.append(item);
  }

  wrap.append(details);
}

function renderMessage(message) {
  const wrap = document.createElement('div');
  wrap.className = 'msg ' + message.role;

  const who = document.createElement('div');
  who.className = 'who';
  who.textContent = message.role === 'user' ? 'You' : 'RAG Assistant';

  const body = document.createElement('div');
  body.className = 'body';
  body.textContent = message.text || '';

  wrap.append(who, body);

  if (message.role === 'assistant' && message.sources) {
    renderSources(wrap, message.sources);
  }

  if (message.error) {
    wrap.classList.add('error');
  }

  return wrap;
}

function renderCurrentSession() {
  const container = $('#messages');
  container.replaceChildren();

  const session = getCurrentSession();

  if (!session) {
    $('#chat-title').textContent = 'New conversation';
    container.append(createWelcome());
    return;
  }

  $('#chat-title').textContent = session.title || 'New conversation';

  history = [...(session.messages || [])];

  if (history.length === 0) {
    container.append(createWelcome());
    return;
  }

  for (const message of history) {
    container.append(renderMessage(message));
  }

  scrollDown();
}

function addMessage(role, text, sources = []) {
  const session = getCurrentSession();
  if (!session) return null;

  const message = { role, text, sources };

  history.push(message);
  session.messages = history;

  const intro = document.querySelector('.intro');
  if (intro) intro.remove();

  const wrap = renderMessage(message);
  $('#messages').append(wrap);

  saveCurrentSession();
  scrollDown();

  return { wrap, body: wrap.querySelector('.body'), message };
}

/* ---------------- Document upload ---------------- */

async function uploadFiles(files) {
  if (files.length === 0 || isUploading) return;

  isUploading = true;
  $('#attach-btn').disabled = true;

  const btn = $('#ask-btn');
  btn.disabled = true;

  let successful = 0;

  try {
    for (const file of files) {
      setUploadStatus('Uploading and indexing "' + file.name + '"...');

      const form = new FormData();
      form.append('file', file);

      const response = await fetch(API + '/api/documents', {
        method: 'POST',
        body: form
      });

      if (!response.ok) {
        throw new Error('"' + file.name + '": ' + await errorText(response));
      }

      const result = await response.json();

      const docs = loadDocs().filter((d) => d.source !== result.source);
      docs.unshift(result);
      saveDocs(docs);

      successful++;

      setUploadStatus(
        'Indexed "' + result.source + '" (' + result.chunks + ' passages).'
      );

      updateDocumentStatus();
    }

    if (successful > 0) {
      setUploadStatus(
        successful + (successful === 1
          ? ' document indexed successfully.'
          : ' documents indexed successfully.')
      );
    }
  } catch (error) {
    const message = error instanceof TypeError
      ? networkMessage()
      : error.message;

    setUploadStatus(message, true);
  } finally {
    isUploading = false;
    $('#attach-btn').disabled = false;
    btn.disabled = false;
    $('#file').value = '';
    $('#question').focus();
  }
}

$('#attach-btn').addEventListener('click', () => {
  if (!isUploading && !isAsking) {
    $('#file').click();
  }
});

$('#file').addEventListener('change', async (event) => {
  const files = Array.from(event.target.files || []);

  const allowed = ['pdf', 'docx', 'txt', 'md'];
  const validFiles = [];
  const invalidFiles = [];

  for (const file of files) {
    const extension = file.name.split('.').pop().toLowerCase();

    if (allowed.includes(extension)) {
      validFiles.push(file);
    } else {
      invalidFiles.push(file.name);
    }
  }

  if (invalidFiles.length > 0) {
    setUploadStatus(
      'Unsupported file type: ' + invalidFiles.join(', '),
      true
    );
  }

  if (validFiles.length > 0) {
    await uploadFiles(validFiles);
  }

  event.target.value = '';
});

/* ---------------- Server-sent events ---------------- */

function parseSse(block) {
  let event = 'message';
  const data = [];

  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith('event:')) {
      event = line.slice(6).trim();
    } else if (line.startsWith('data:')) {
      data.push(line.slice(5).trimStart());
    }
  }

  if (data.length === 0) return null;

  try {
    return { event, data: JSON.parse(data.join('\n')) };
  } catch {
    return null;
  }
}

async function askQuestion(question) {
  if (!question || isAsking || isUploading) return;

  if (!getCurrentSession()) {
    createSession();
  }

  isAsking = true;

  const input = $('#question');
  const askButton = $('#ask-btn');
  const attachButton = $('#attach-btn');

  input.value = '';
  askButton.disabled = true;
  attachButton.disabled = true;

  const session = getCurrentSession();
  const isFirstMessage = session && session.messages.length === 0;

  addMessage('user', question);

  if (isFirstMessage) {
    updateSessionTitle(question);
    $('#chat-title').textContent = getCurrentSession().title;
  }

  const answer = addMessage('assistant', 'Searching your documents...');

  let responseText = '';
  let started = false;
  let sources = [];

  try {
    const response = await fetch(API + '/api/chat/stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream'
      },
      body: JSON.stringify({
        question,
        history: history
          .filter((m) => m.role === 'user' || m.role === 'assistant')
          .slice(0, -2)
          .slice(-6)
          .map(({ role, text }) => ({
            role,
            content: text
          }))
      })
    });

    if (!response.ok) {
      throw new Error(await errorText(response));
    }

    if (!response.body) {
      throw new Error('Your browser does not support response streaming.');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      let index;
      while ((index = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);

        const event = parseSse(block);
        if (!event) continue;

        if (event.event === 'sources') {
          sources = Array.isArray(event.data) ? event.data : [];

          const existing = answer.wrap.querySelector('.sources');
          if (existing) existing.remove();

          renderSources(answer.wrap, sources);
          answer.message.sources = sources;
          saveCurrentSession();
        } else if (event.event === 'token') {
          if (!started) {
            answer.body.textContent = '';
            started = true;
          }

          responseText += event.data.t || '';
          answer.body.textContent = responseText;

          answer.message.text = responseText;
          scrollDown();
        } else if (event.event === 'error') {
          throw new Error(event.data.message || 'The server returned an error.');
        }
      }
    }

    if (!started && !responseText) {
      answer.body.textContent = 'No answer was returned.';
    }

    answer.message.text = responseText || answer.body.textContent;
    answer.message.sources = sources;
    saveCurrentSession();

  } catch (error) {
    answer.wrap.classList.add('error');

    const message = error instanceof TypeError
      ? networkMessage()
      : error.message;

    answer.body.textContent =
      (responseText ? responseText + '\n\n' : '') + message;

    answer.message.text = answer.body.textContent;
    answer.message.error = true;
    saveCurrentSession();

  } finally {
    isAsking = false;
    askButton.disabled = false;
    attachButton.disabled = false;
    input.focus();
  }
}

/* ---------------- Chat form ---------------- */

$('#chat-form').addEventListener('submit', async (event) => {
  event.preventDefault();

  const question = $('#question').value.trim();
  if (!question) return;

  await askQuestion(question);
});

$('#messages').addEventListener('click', async (event) => {
  const suggestion = event.target.closest('[data-question]');
  if (!suggestion) return;

  await askQuestion(suggestion.dataset.question);
});

/* ---------------- New chat ---------------- */

$('#new-chat').addEventListener('click', () => {
  if (isAsking || isUploading) return;
  createSession();
});

/* ---------------- Initialize ---------------- */

function initializeApp() {
  initializeTheme();
  updateDocumentStatus();

  if (!currentSessionId || !sessions.some((s) => s.id === currentSessionId)) {
    if (sessions.length > 0) {
      currentSessionId = sessions[0].id;
      localStorage.setItem(ACTIVE_SESSION_KEY, currentSessionId);
    } else {
      createSession();
    }
  }

  const session = getCurrentSession();
  history = session ? [...session.messages] : [];

  renderSessions();
  renderCurrentSession();
}

initializeApp();
