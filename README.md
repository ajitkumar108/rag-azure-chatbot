# RAG Chatbot: Spring Boot + GPT-4o mini + Azure AI Search

Upload documents, then chat with them. Answers come from GPT-4o mini, use only your documents, stream in live, and show their sources.

```
rag-azure-chatbot/
├── backend/    Java, Spring Boot 4, Spring AI  (API on http://localhost:8080)
└── frontend/   Plain HTML/CSS/JS chatbot UI    (open in a browser)
```

## 1. How it works

```
Browser (frontend)                Spring Boot (backend)                  Cloud
──────────────────                ─────────────────────                  ─────
Upload file  ───────────────────► DocumentController
                                   IngestionService
                                    1. Tika reads the text
                                    2. split into ~800-token chunks
                                    3. embed each chunk ───────────────► OpenAI (embeddings)
                                    4. store text + vector ────────────► Azure AI Search index

Ask question ───────────────────► ChatController → RagService
                                    1. embed the question ─────────────► OpenAI (embeddings)
                                    2. find top-5 similar chunks ──────► Azure AI Search
                                    3. build prompt: context + question
                                    4. stream the answer ──────────────► OpenAI (gpt-4o-mini)
Tokens appear live  ◄───────────── Server-Sent Events (sources first, then text)
```

**RAG in one sentence:** instead of asking the model from memory, we first look up the relevant passages in your documents and give them to the model with the question.

## 2. Backend code map

| File | What it does |
|---|---|
| `config/AzureSearchConfig.java` | Connects to Azure AI Search and creates the `VectorStore` (index is auto-created) |
| `config/WebConfig.java` | CORS, so the frontend on another port can call the API |
| `ingestion/IngestionService.java` | File -> text -> chunks -> embeddings -> Azure. Re-uploading a file replaces its old chunks |
| `ingestion/DocumentController.java` | `POST /api/documents`, `DELETE /api/documents?source=` |
| `chat/RagService.java` | Retrieve, build the prompt, stream the answer |
| `chat/PromptBuilder.java` | Builds the prompt text (unit tested) |
| `chat/ChatController.java` | `POST /api/chat/stream` (SSE) |
| `chat/ChatRequest.java` | Question + recent history sent by the frontend |
| `common/GlobalExceptionHandler.java` | Errors always come back as `{"error": "..."}` |
| `application.yml` | All settings and environment variables |

The backend keeps **no chat state**. The frontend sends the last few messages with each question.

## 3. One-time setup

### Azure AI Search
1. In the Azure portal create an **Azure AI Search** service (the Free tier is enough to learn; check the current limits).
2. Open it and note the **URL**, like `https://my-search.search.windows.net`.
3. Go to **Settings > Keys** and copy an **admin key**.

You do not need to create the index. The app creates `rag-chatbot-index` on first start.

### OpenAI
Create an API key at platform.openai.com. This project uses `gpt-4o-mini` for chat and `text-embedding-3-small` for embeddings.

### Tools
Java 21+ and Maven 3.9+. Keep the project **outside OneDrive** (for example `C:\dev\rag-azure-chatbot`), because OneDrive can lock files during builds.

## 4. Run the backend

PowerShell:

```powershell
cd backend
$env:OPENAI_API_KEY="sk-..."
$env:AZURE_SEARCH_ENDPOINT="https://my-search.search.windows.net"
$env:AZURE_SEARCH_API_KEY="your-admin-key"
mvn spring-boot:run
```

macOS/Linux: use `export NAME=value` instead of `$env:NAME="value"`.

Wait for `Started RagAzureApplication`. The variables last only for that terminal window.

Run the tests with `mvn test`.

## 5. Run the frontend

Easiest: double-click `frontend/index.html`. It works from a file because the backend allows all origins in development.

Or serve it (any one):
```
cd frontend
npx serve -l 5500 .
python -m http.server 5500
```
then open http://localhost:5500. In VS Code you can also use the Live Server extension.

If your backend is not at `http://localhost:8080`, edit `frontend/config.js`.

## 6. Try it
1. Upload a PDF or text file in the left panel.
2. Wait for "Indexed ... passages".
3. Ask a question about it. Expand **Sources** under the answer to see the passages used.
4. Ask a follow-up ("and what about the second point?") to test the chat history.
5. Ask something not in the document. The bot should say it doesn't know.

New documents become searchable within a few seconds.

## 7. API

| Method | Path | Body | Result |
|---|---|---|---|
| POST | `/api/documents` | multipart `file` | `201 {"source","chunks"}` |
| DELETE | `/api/documents?source=name.pdf` | | `204` |
| POST | `/api/chat/stream` | `{"question","history":[{"role","content"}]}` | SSE stream |

SSE events: `sources` (citations array), `token` (`{"t":"..."}`), `done`, `error`.

```bash
curl -N -X POST localhost:8080/api/chat/stream -H "Content-Type: application/json" \
  -d '{"question":"What is the leave policy?","history":[]}'
```

## 8. Settings (`backend/src/main/resources/application.yml`)

| Setting | Default | Meaning |
|---|---|---|
| `OPENAI_API_KEY` | required | OpenAI key |
| `AZURE_SEARCH_ENDPOINT` / `AZURE_SEARCH_API_KEY` | required | Azure AI Search URL and admin key |
| `AZURE_SEARCH_INDEX` | `rag-chatbot-index` | Index name (lowercase letters, digits, dashes) |
| `CHAT_MODEL` | `gpt-4o-mini` | Chat model |
| `EMBEDDING_MODEL` | `text-embedding-3-small` | Embedding model |
| `app.rag.top-k` | 5 | Chunks retrieved per question |
| `app.rag.similarity-threshold` | 0.0 | Minimum similarity. Raise it to ignore weak matches |
| `CORS_ORIGINS` | `*` | Allowed websites. Set your real site in production |

## 9. Troubleshooting

| Problem | Fix |
|---|---|
| Startup error: could not resolve placeholder `OPENAI_API_KEY` (or `AZURE_SEARCH_...`) | Set the environment variable in the same terminal |
| 401/403 from Azure at startup | Wrong endpoint or you used a query key instead of an admin key |
| Frontend says "Cannot reach the backend" | Backend not running, or wrong URL in `frontend/config.js` |
| Answer is always "couldn't find anything" | Wait a few seconds after upload, and keep `similarity-threshold` at 0.0 |
| Index errors after changing `filterMetadataFields` or the embedding model | Delete the index in the Azure portal and restart so it is recreated |
| `type "..." not found` or method not found while compiling | Spring AI 2.x is new. Check the Azure vector store page on docs.spring.io/spring-ai for renamed classes |
| Build fails with a missing `.class` file | Move the project out of OneDrive |

## 10. Limits and next steps

- No login: anyone who can reach the API can upload and ask. Add Spring Security before putting it online.
- The Azure admin key is a secret. Keep it in environment variables, never in Git.
- Next steps: user accounts with per-user filters (add `userId` to `filterMetadataFields`), a document list stored in a database, hybrid search, answer-quality tests, deployment to Azure App Service.

## 11. Using Azure OpenAI instead of OpenAI

This project calls OpenAI directly. To use GPT-4o mini deployed in your own Azure OpenAI resource, you replace the `spring-ai-starter-model-openai` dependency and the `spring.ai.openai` settings with Azure OpenAI ones (endpoint, key, and deployment names). The property names have changed between Spring AI versions, so check the current Azure OpenAI page in the Spring AI docs. The rest of the code stays the same.
