// Plain JavaScript chatbot. No framework, no build step.
// It talks to the Spring Boot backend at APP_CONFIG.API_BASE.
//   POST   /api/documents          upload a file
//   DELETE /api/documents?source=  remove a file's chunks
//   POST   /api/chat/stream        ask a question (answer streams back as Server-Sent Events)

const API = window.APP_CONFIG.API_BASE;
const $ = (sel) => document.querySelector(sel);

// The conversation so far. Sent with each question so follow-ups make sense.
let history = [];

/* ---------- helpers ---------- */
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

/* ---------- uploaded file list (names are remembered in this browser) ---------- */
function loadDocs() {
  try { return JSON.parse(localStorage.getItem('docs') || '[]'); } catch { return []; }
}
function saveDocs(docs) {
  localStorage.setItem('docs', JSON.stringify(docs));
}

function renderDocs() {
  const docs = loadDocs();
  const list = $('#docs');
  list.replaceChildren();
  $('#docs-empty').classList.toggle('hidden', docs.length > 0);
  for (const d of docs) {
    const li = document.createElement('li');
    const label = document.createElement('span'); label.className = 'name';
    label.textContent = d.source;
    const meta = document.createElement('span'); meta.className = 'meta';
    meta.textContent = d.chunks + ' passages';
    label.append(meta);
    const del = document.createElement('button'); del.textContent = 'Remove';
    del.addEventListener('click', () => removeDoc(d.source));
    li.append(label, del);
    list.append(li);
  }
}

async function removeDoc(source) {
  try {
    const res = await fetch(API + '/api/documents?source=' + encodeURIComponent(source), { method: 'DELETE' });
    if (!res.ok) throw new Error(await errorText(res));
    saveDocs(loadDocs().filter((d) => d.source !== source));
    renderDocs();
    $('#upload-status').textContent = 'Removed "' + source + '".';
  } catch (err) {
    $('#upload-status').textContent = err instanceof TypeError ? networkMessage() : err.message;
  }
}

$('#upload-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const files = Array.from($('#file').files);
  if (files.length === 0) return;
  const btn = $('#upload-btn');
  btn.disabled = true;
  const status = $('#upload-status');

  for (const file of files) {
    status.textContent = 'Indexing "' + file.name + '"...';
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch(API + '/api/documents', { method: 'POST', body: form });
      if (!res.ok) throw new Error(await errorText(res));
      const result = await res.json(); // { source, chunks }
      const docs = loadDocs().filter((d) => d.source !== result.source);
      docs.unshift(result);
      saveDocs(docs);
      renderDocs();
      status.textContent = 'Indexed "' + result.source + '" (' + result.chunks + ' passages).';
    } catch (err) {
      status.textContent = err instanceof TypeError ? networkMessage() : '"' + file.name + '": ' + err.message;
      break;
    }
  }
  $('#file').value = '';
  btn.disabled = false;
});

/* ---------- chat ---------- */
function addMessage(role, text) {
  const intro = document.querySelector('.intro');
  if (intro) intro.remove();
  const wrap = document.createElement('div');
  wrap.className = 'msg ' + role;
  const who = document.createElement('div'); who.className = 'who';
  who.textContent = role === 'user' ? 'You' : 'Assistant';
  const body = document.createElement('div'); body.className = 'body'; body.textContent = text;
  wrap.append(who, body);
  $('#messages').append(wrap);
  scrollDown();
  return { wrap, body };
}

function scrollDown() {
  const m = $('#messages');
  m.scrollTop = m.scrollHeight;
}

function renderSources(wrap, sources) {
  if (!sources || sources.length === 0) return;
  const details = document.createElement('details'); details.className = 'sources';
  const summary = document.createElement('summary');
  summary.textContent = 'Sources (' + sources.length + ')';
  details.append(summary);
  for (const s of sources) {
    const item = document.createElement('div'); item.className = 'source';
    const title = document.createElement('span'); title.className = 'src-name';
    title.textContent = '[' + s.index + '] ' + s.source;
    const snippet = document.createElement('p'); snippet.textContent = s.snippet;
    item.append(title, snippet);
    details.append(item);
  }
  wrap.append(details);
}

// Turns one SSE block ("event: x\ndata: {...}") into { event, data }.
function parseSse(block) {
  let event = 'message';
  const data = [];
  for (const line of block.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5));
  }
  if (data.length === 0) return null;
  try { return { event, data: JSON.parse(data.join('\n')) }; } catch { return null; }
}

$('#chat-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('#question');
  const question = input.value.trim();
  if (!question) return;
  input.value = '';
  $('#ask-btn').disabled = true;

  addMessage('user', question);
  const answer = addMessage('assistant', 'Searching your documents...');
  let text = '';
  let started = false;

  try {
    // fetch() + a stream reader (not EventSource) because we need a POST with a JSON body.
    const res = await fetch(API + '/api/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({ question, history: history.slice(-6) }),
    });
    if (!res.ok) throw new Error(await errorText(res));

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let idx;
      while ((idx = buffer.indexOf('\n\n')) >= 0) {
        const evt = parseSse(buffer.slice(0, idx));
        buffer = buffer.slice(idx + 2);
        if (!evt) continue;

        if (evt.event === 'sources') {
          renderSources(answer.wrap, evt.data);
        } else if (evt.event === 'token') {
          if (!started) { answer.body.textContent = ''; started = true; }
          text += evt.data.t;
          answer.body.textContent = text;
          scrollDown();
        } else if (evt.event === 'error') {
          throw new Error(evt.data.message);
        }
      }
    }

    // Remember this exchange for follow-up questions.
    history.push({ role: 'user', content: question });
    history.push({ role: 'assistant', content: text });
    history = history.slice(-12);

  } catch (err) {
    answer.wrap.classList.add('error');
    const msg = err instanceof TypeError ? networkMessage() : err.message;
    answer.body.textContent = (started ? text + '\n\n' : '') + msg;
  } finally {
    $('#ask-btn').disabled = false;
    input.focus();
  }
});

$('#new-chat').addEventListener('click', () => {
  history = [];
  const box = $('#messages');
  box.replaceChildren();
  const p = document.createElement('p');
  p.className = 'muted intro';
  p.textContent = 'New chat started. Ask a question about your documents.';
  box.append(p);
});

/* ---------- start ---------- */
renderDocs();
