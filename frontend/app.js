/* =====================================================
   RAG WORKSPACE - APP.JS
   Plain JavaScript frontend. No framework, no build step.

   Every conversation (session) has its own id, its own messages and its own documents.
   The id is sent with every request, so the backend keeps conversations completely separate:
     POST   /api/documents            upload a file into ONE conversation
     DELETE /api/documents            remove one file from ONE conversation
     POST   /api/chat/stream          ask a question inside ONE conversation (answer streams back)
     DELETE /api/sessions/{id}        delete everything a conversation uploaded

   If the server cannot delete (for example it is offline), you are asked whether to remove
   the item from this list anyway, so you are never stuck.
===================================================== */

const API = window.APP_CONFIG.API_BASE;
const $ = (selector) => document.querySelector(selector);

const STORAGE_KEY = "rag-workspace-sessions";
const THEME_KEY = "rag-workspace-theme";
const SEARCHING_TEXT = "Searching your documents...";

let sessions = loadSessions();
let activeSessionId = null;
let sending = false;

/* =====================================================
   HELPERS
===================================================== */

/* crypto.randomUUID only exists on https or localhost, so keep a fallback. */
function newId() {
    if (window.crypto && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
    });
}

function formatDateTime(timestamp) {
    if (!timestamp) return "";
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleString(undefined, {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
    });
}

async function errorText(response) {
    try {
        const body = await response.json();
        return body.error || body.message || response.statusText;
    } catch {
        return response.statusText || "Request failed";
    }
}

/* =====================================================
   STORAGE AND SESSION HELPERS
===================================================== */

function loadSessions() {
    try {
        const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
        if (!Array.isArray(data)) return [];

        /* A page refresh during an upload leaves a document stuck on "uploading". */
        data.forEach((session) => {
            (session.docs || []).forEach((doc) => {
                if (doc.status === "uploading" || doc.status === "indexing") {
                    doc.status = "error";
                    doc.statusText = "Interrupted. Remove it and upload again.";
                }
            });
        });
        return data;
    } catch {
        return [];
    }
}

function saveSessions() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
}

function currentSession() {
    return sessions.find((session) => session.id === activeSessionId);
}

function findSession(sessionId) {
    return sessions.find((session) => session.id === sessionId);
}

function createSession() {
    const session = {
        id: newId(),
        title: "New conversation",
        messages: [],
        docs: [],
        createdAt: new Date().toISOString()
    };

    sessions.unshift(session);
    activeSessionId = session.id;

    saveSessions();
    renderAll();

    return session;
}

async function deleteSession(sessionId) {
    const session = findSession(sessionId);
    if (!session) return;

    if (sending && sessionId === activeSessionId) {
        alert("Please wait for the current answer to finish.");
        return;
    }

    if (!confirm(`Delete "${session.title}" and its documents?`)) return;

    /* Only ask the server when something was actually indexed in this conversation. */
    const hasIndexedDocs = (session.docs || []).some((doc) => doc.status === "done");

    if (hasIndexedDocs) {
        try {
            const response = await fetch(
                `${API}/api/sessions/${encodeURIComponent(sessionId)}`,
                { method: "DELETE" }
            );
            if (!response.ok) {
                throw new Error(await errorText(response));
            }
        } catch (error) {
            const reason = error instanceof TypeError
                ? "Cannot reach the backend. Is it running?"
                : (error.message || "unknown error");

            /* Never leave the user stuck: allow removing it from the list anyway. */
            const goOn = confirm(
                "The server could not delete this conversation's documents:\n" +
                reason +
                "\n\nDelete the conversation from this list anyway?"
            );
            if (!goOn) return;
        }
    }

    sessions = sessions.filter((item) => item.id !== sessionId);
    saveSessions();

    if (sessions.length === 0) {
        createSession();
        return;
    }

    if (activeSessionId === sessionId) {
        activeSessionId = sessions[0].id;
    }
    renderAll();
}

/* =====================================================
   SIDEBAR - CONVERSATIONS
===================================================== */

function renderSessions() {
    const container = $("#sessions");
    if (!container) return;

    container.replaceChildren();

    sessions.forEach((session) => {
        const item = document.createElement("div");
        item.className = "session" + (session.id === activeSessionId ? " active" : "");

        const icon = document.createElement("span");
        icon.className = "session-icon";
        icon.textContent = "▤";

        const title = document.createElement("span");
        title.className = "session-title";
        title.textContent = session.title;

        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "session-delete";
        remove.title = "Delete conversation";
        remove.setAttribute("aria-label", "Delete conversation");
        remove.textContent = "×";
        remove.addEventListener("click", (event) => {
            event.stopPropagation();
            deleteSession(session.id);
        });

        item.append(icon, title, remove);

        item.addEventListener("click", () => {
            if (activeSessionId === session.id) return;
            activeSessionId = session.id;
            renderAll();
        });

        container.append(item);
    });
}

/* =====================================================
   SOURCES
===================================================== */

function renderSources(wrap, sources) {
    if (!Array.isArray(sources) || sources.length === 0) return;

    const details = document.createElement("details");
    details.className = "sources";

    const summary = document.createElement("summary");
    summary.textContent = `Sources (${sources.length})`;
    details.append(summary);

    sources.forEach((source) => {
        const item = document.createElement("div");
        item.className = "source";

        const title = document.createElement("div");
        title.className = "src-name";
        title.textContent = `[${source.index}] ${source.source}`;

        const snippet = document.createElement("p");
        snippet.textContent = source.snippet || "";

        item.append(title, snippet);
        details.append(item);
    });

    /* Keep the sources above the time stamp. */
    const time = wrap.querySelector(".message-time");
    if (time) {
        wrap.insertBefore(details, time);
    } else {
        wrap.append(details);
    }
}

/* =====================================================
   MESSAGE RENDERING
===================================================== */

function renderMessage(message) {
    const wrap = document.createElement("div");
    wrap.className = `msg ${message.role}`;
    wrap.dataset.messageId = message.id;

    const who = document.createElement("div");
    who.className = "who";
    who.textContent = message.role === "user" ? "You" : "RAG Assistant";

    const body = document.createElement("div");
    body.className = "body";
    body.textContent = message.content || "";

    wrap.append(who, body);

    const time = document.createElement("div");
    time.className = "message-time";
    time.textContent = formatDateTime(message.timestamp);
    wrap.append(time);

    if (message.sources && message.sources.length) {
        renderSources(wrap, message.sources);
    }

    return wrap;
}

function renderMessages() {
    const container = $("#messages");
    if (!container) return;

    container.replaceChildren();

    const session = currentSession();

    if (!session || session.messages.length === 0) {
        const welcome = document.createElement("div");
        welcome.className = "welcome";

        const icon = document.createElement("div");
        icon.className = "welcome-icon";
        icon.textContent = "✦";

        const heading = document.createElement("h2");
        heading.textContent = "How can I help you today?";

        const paragraph = document.createElement("p");
        paragraph.textContent =
            "Upload your documents and ask questions. " +
            "I'll find relevant information from your files.";

        welcome.append(icon, heading, paragraph);
        container.append(welcome);
        return;
    }

    session.messages.forEach((message) => {
        container.append(renderMessage(message));
    });

    scrollDown();
}

function scrollDown() {
    const messages = $("#messages");
    if (messages) {
        messages.scrollTop = messages.scrollHeight;
    }
}

/* =====================================================
   DOCUMENT LIST
===================================================== */

function renderDocuments() {
    const container = $("#upload-list");
    if (!container) return;

    container.replaceChildren();

    const session = currentSession();
    if (!session) return;

    session.docs.forEach((doc) => {
        const card = document.createElement("div");
        card.className = "upload-card";

        const info = document.createElement("div");
        info.className = "upload-info";

        const filename = document.createElement("span");
        filename.className = "upload-filename";
        filename.textContent = "📄 " + doc.source;

        const status = document.createElement("span");
        status.className = "upload-status";

        if (doc.status === "done") {
            status.textContent = `Indexed ${doc.chunks} passages ✓`;
        } else {
            status.textContent = doc.statusText || "Uploading...";
        }
        if (doc.status === "error") {
            status.classList.add("error");
        }

        info.append(filename, status);

        const track = document.createElement("div");
        track.className = "progress-track";

        const bar = document.createElement("div");
        bar.className = "progress-bar";

        if (doc.status === "indexing") {
            bar.classList.add("indeterminate");
        } else {
            bar.style.width = `${doc.progress || 0}%`;
        }
        if (doc.status === "done") {
            bar.style.width = "100%";
        }
        if (doc.status === "error") {
            bar.classList.add("error");
        }

        track.append(bar);

        const actions = document.createElement("div");
        actions.className = "upload-actions";

        const removeButton = document.createElement("button");
        removeButton.type = "button";
        removeButton.className = "remove-document";
        removeButton.textContent = "Remove";
        removeButton.disabled = doc.status === "uploading" || doc.status === "indexing";
        removeButton.addEventListener("click", () => {
            removeDocument(session.id, doc.source);
        });

        actions.append(removeButton);

        card.append(info, actions, track);
        container.append(card);
    });
}

/* =====================================================
   DOCUMENT UPLOAD
===================================================== */

function updateDocument(sessionId, source, updates) {
    const session = findSession(sessionId);
    if (!session) return;

    const doc = session.docs.find((item) => item.source === source);
    if (!doc) return;

    Object.assign(doc, updates);
    saveSessions();

    if (activeSessionId === sessionId) {
        renderDocuments();
    }
}

function uploadFile(file) {
    const session = currentSession();
    if (!session) return;

    const sessionId = session.id;

    const existing = session.docs.find((doc) => doc.source === file.name);

    if (existing && existing.status !== "error") {
        alert("This filename is already uploaded in this conversation.");
        return;
    }
    if (existing) {
        /* A failed earlier attempt: replace it with the new one. */
        session.docs = session.docs.filter((doc) => doc !== existing);
    }

    session.docs.push({
        source: file.name,
        chunks: 0,
        progress: 0,
        status: "uploading",
        statusText: "Uploading 0%"
    });

    saveSessions();
    renderDocuments();

    const formData = new FormData();
    formData.append("file", file);
    formData.append("sessionId", sessionId);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API}/api/documents`);

    /* Real browser upload progress */
    xhr.upload.addEventListener("progress", (event) => {
        if (!event.lengthComputable) return;

        const percentage = Math.round((event.loaded / event.total) * 100);

        updateDocument(sessionId, file.name, {
            progress: percentage,
            status: "uploading",
            statusText: `Uploading ${percentage}%`
        });
    });

    /* The file reached the backend. It still has to be read, split and indexed. */
    xhr.upload.addEventListener("load", () => {
        updateDocument(sessionId, file.name, {
            progress: 100,
            status: "indexing",
            statusText: "Processing and indexing..."
        });
    });

    xhr.addEventListener("load", () => {
        let result = null;
        try {
            result = JSON.parse(xhr.responseText);
        } catch {
            /* empty or invalid response */
        }

        if (xhr.status >= 200 && xhr.status < 300 && result) {
            updateDocument(sessionId, file.name, {
                source: result.source || file.name,
                chunks: result.chunks || 0,
                progress: 100,
                status: "done",
                statusText: "Indexed"
            });
        } else {
            const message = (result && (result.error || result.message)) || `Upload failed (${xhr.status})`;
            updateDocument(sessionId, file.name, {
                status: "error",
                statusText: message
            });
        }
    });

    xhr.addEventListener("error", () => {
        updateDocument(sessionId, file.name, {
            status: "error",
            statusText: "Cannot reach the backend. Is it running?"
        });
    });

    xhr.addEventListener("abort", () => {
        updateDocument(sessionId, file.name, {
            status: "error",
            statusText: "Upload cancelled"
        });
    });

    xhr.send(formData);
}

const attachButton = $("#attach-btn");
const fileInput = $("#file");

if (attachButton && fileInput) {
    attachButton.addEventListener("click", () => fileInput.click());

    fileInput.addEventListener("change", (event) => {
        Array.from(event.target.files || []).forEach((file) => uploadFile(file));
        event.target.value = "";
    });
}

/* =====================================================
   REMOVE DOCUMENT
===================================================== */

async function removeDocument(sessionId, source) {
    const session = findSession(sessionId);
    if (!session) return;

    const doc = session.docs.find((item) => item.source === source);
    if (!doc) return;

    /* A failed upload exists only in this browser, so no server call is needed. */
    if (doc.status === "error") {
        session.docs = session.docs.filter((item) => item !== doc);
        saveSessions();
        if (activeSessionId === sessionId) renderDocuments();
        return;
    }

    if (doc.status !== "done") return;

    if (!confirm(`Remove "${source}" from this conversation?`)) return;

    try {
        const url =
            `${API}/api/documents` +
            `?source=${encodeURIComponent(source)}` +
            `&sessionId=${encodeURIComponent(sessionId)}`;

        const response = await fetch(url, { method: "DELETE" });

        if (!response.ok) {
            const detail = await errorText(response);
            throw new Error(`Could not remove document (${response.status}). ${detail || ""}`.trim());
        }

        session.docs = session.docs.filter((item) => item.source !== source);
        saveSessions();

        if (activeSessionId === sessionId) renderDocuments();

    } catch (error) {
        const reason = error instanceof TypeError
            ? "Cannot reach the backend. Is it running?"
            : (error.message || "Document removal failed.");

        /* Never leave the user stuck: allow removing it from the list anyway. */
        const removeAnyway = confirm(
            "The server could not delete this document's indexed data:\n" +
            reason +
            "\n\nRemove it from this list anyway?"
        );

        if (removeAnyway) {
            session.docs = session.docs.filter((item) => item.source !== source);
            saveSessions();
            if (activeSessionId === sessionId) renderDocuments();
        }
    }
}

/* =====================================================
   CHAT MESSAGE HELPERS
===================================================== */

function setChatTitle() {
    const session = currentSession();
    const title = $("#chat-title");
    if (title) {
        title.textContent = (session && session.title) || "New conversation";
    }
}

function addMessage(sessionId, role, content, sources = []) {
    const session = findSession(sessionId);
    if (!session) return null;

    const message = {
        id: newId(),
        role,
        content,
        sources,
        timestamp: new Date().toISOString()
    };

    session.messages.push(message);

    if (role === "user" && session.title === "New conversation") {
        session.title = content.length > 35 ? content.substring(0, 35) + "..." : content;
    }

    saveSessions();

    if (activeSessionId === sessionId) {
        setChatTitle();
        renderSessions();
        renderMessages();
    }

    return message;
}

/* Changes one message on screen without rebuilding the whole chat. */
function updateMessage(sessionId, messageId, updates) {
    const session = findSession(sessionId);
    if (!session) return;

    const message = session.messages.find((item) => item.id === messageId);
    if (!message) return;

    Object.assign(message, updates);
    saveSessions();

    if (activeSessionId !== sessionId) return;

    const container = $("#messages");
    if (!container) return;

    const element = Array.from(container.querySelectorAll(".msg"))
        .find((el) => el.dataset.messageId === messageId);

    if (!element) {
        renderMessages();
        return;
    }

    if (Object.prototype.hasOwnProperty.call(updates, "content")) {
        const body = element.querySelector(".body");
        if (body) body.textContent = message.content || "";
    }

    if (Object.prototype.hasOwnProperty.call(updates, "sources")) {
        const old = element.querySelector(".sources");
        if (old) old.remove();
        renderSources(element, message.sources);
    }

    if (Object.prototype.hasOwnProperty.call(updates, "timestamp")) {
        const time = element.querySelector(".message-time");
        if (time) time.textContent = formatDateTime(message.timestamp);
    }

    scrollDown();
}

/* =====================================================
   SSE PARSING
===================================================== */

/* Turns one block ("event: x" + "data: {...}") into { event, data }. */
function parseSse(block) {
    let event = "message";
    const data = [];

    for (const line of block.split("\n")) {
        if (line.startsWith("event:")) {
            event = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
            data.push(line.slice(5).trimStart());
        }
    }

    if (data.length === 0) return null;

    try {
        return { event, data: JSON.parse(data.join("\n")) };
    } catch {
        return null;
    }
}

/* =====================================================
   CHAT
===================================================== */

const chatForm = $("#chat-form");

if (chatForm) {
    chatForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        if (sending) return;

        const input = $("#question");
        const askButton = $("#ask-btn");
        const question = input.value.trim();
        if (!question) return;

        const session = currentSession();
        if (!session) return;

        const sessionId = session.id;

        /* Only finished messages of THIS conversation are sent as history. */
        const history = session.messages
            .filter((m) => m.content && m.content !== SEARCHING_TEXT)
            .slice(-12)
            .map((m) => ({ role: m.role, content: m.content }));

        sending = true;
        if (askButton) askButton.disabled = true;
        input.value = "";

        const userMessage = addMessage(sessionId, "user", question);
        const answer = addMessage(sessionId, "assistant", SEARCHING_TEXT);

        if (!userMessage || !answer) {
            sending = false;
            if (askButton) askButton.disabled = false;
            return;
        }

        let responseText = "";
        let receivedToken = false;

        try {
            const response = await fetch(`${API}/api/chat/stream`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Accept": "text/event-stream"
                },
                body: JSON.stringify({ question, sessionId, history })
            });

            if (!response.ok) {
                throw new Error((await errorText(response)) || `Chat request failed (${response.status})`);
            }
            if (!response.body) {
                throw new Error("Streaming is not supported by this response.");
            }

            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = "";

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                buffer += decoder.decode(value, { stream: true });
                buffer = buffer.replace(/\r\n/g, "\n"); /* LF and CRLF separators */

                let index;
                while ((index = buffer.indexOf("\n\n")) >= 0) {
                    const block = buffer.slice(0, index);
                    buffer = buffer.slice(index + 2);

                    const evt = parseSse(block);
                    if (!evt) continue;

                    if (evt.event === "sources") {
                        updateMessage(sessionId, answer.id, { sources: evt.data });

                    } else if (evt.event === "token") {
                        receivedToken = true;
                        responseText += evt.data.t || "";
                        updateMessage(sessionId, answer.id, { content: responseText });

                    } else if (evt.event === "error") {
                        throw new Error(evt.data.message || "AI response failed.");
                    }
                }
            }

            /* Handle a last event left in the buffer. */
            if (buffer.trim()) {
                const evt = parseSse(buffer);
                if (evt && evt.event === "error") {
                    throw new Error(evt.data.message || "AI response failed.");
                }
                if (evt && evt.event === "token") {
                    receivedToken = true;
                    responseText += evt.data.t || "";
                }
                if (evt && evt.event === "sources") {
                    updateMessage(sessionId, answer.id, { sources: evt.data });
                }
            }

            if (!receivedToken) {
                responseText = "No response received.";
            }

            updateMessage(sessionId, answer.id, {
                content: responseText,
                timestamp: new Date().toISOString()
            });

        } catch (error) {
            const reason = error instanceof TypeError
                ? "Cannot reach the backend. Is it running?"
                : error.message || "Something went wrong.";

            updateMessage(sessionId, answer.id, {
                content: responseText ? `${responseText}\n\n${reason}` : reason,
                timestamp: new Date().toISOString()
            });

        } finally {
            sending = false;
            if (askButton) askButton.disabled = false;
            if (activeSessionId === sessionId) input.focus();
        }
    });
}

/* =====================================================
   NEW CONVERSATION
===================================================== */

const newChatButton = $("#new-chat");

if (newChatButton) {
    newChatButton.addEventListener("click", () => {
        createSession();
        const input = $("#question");
        if (input) input.focus();
    });
}

/* =====================================================
   THEME
===================================================== */

function applyTheme(theme) {
    const isLight = theme === "light";

    document.body.classList.toggle("light", isLight);

    const button = $("#theme-toggle");
    if (button) {
        button.textContent = isLight ? "☾ Dark mode" : "☀ Light mode";
    }

    localStorage.setItem(THEME_KEY, isLight ? "light" : "dark");
}

const themeButton = $("#theme-toggle");

if (themeButton) {
    themeButton.addEventListener("click", () => {
        const isLight = document.body.classList.contains("light");
        applyTheme(isLight ? "dark" : "light");
    });
}

/* =====================================================
   RENDER ALL + START
===================================================== */

function renderAll() {
    setChatTitle();
    renderSessions();
    renderMessages();
    renderDocuments();
}

applyTheme(localStorage.getItem(THEME_KEY) || "dark");

if (sessions.length === 0) {
    createSession();
} else {
    activeSessionId = sessions[0].id;
    saveSessions();
    renderAll();
}