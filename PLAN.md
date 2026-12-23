# PLAN

This app is built on top of the Lakebase starter template. It's a basic CRUD app-a todo application.
Here are the important files and directories:

- `./server/` -> backend
- `./server/routes/lakebase/` -> lakebase code
- `./client/` -> frontend
- `./databricks.yml` -> databricks configuration

## Features

You are going to build a knowledge-base note-taking application. It contains the following features:

- Time tracking
- Prioritization
- Tagging
- Interconnected notes
- Agent assistant with RAG

# New Plan

Currently, the application is faulty and not working. Write a set of plans in a `plans` directory. Base it from this PLAN.md. However, for the
AI Assistant RAG, base it from the `./RAG_TEMPLATE.md`.

Your task is to create new plans that are related to each other in `plans` directory with a clear naming scheme. Do not build the project, just build/write the plans
to update this application's codebase and architecture.

---

# Use case: Shift Handoff knowledge base

The knowledge base is for a packaging line. Supervisors write shift notes: standing instructions (with versions), shift logs (open or resolved) and evidence (checks, photos described in text). The incoming supervisor has one question at the start of a shift: **"Which instruction applies now, and what is still open?"**

Plain similarity search can't answer that safely: when instruction v1 and v2 both exist, the old one can score higher. So the assistant adds one deterministic rule on top of the RAG template: **within a `doc_key`, only the latest effective version is used as context; older versions are shown as superseded and never cited.**

All data in this repo is synthetic.

## Decisions (answered during plan mode)

| Question | Decision |
|---|---|
| Where do notes, tags and vectors live? | Lakebase Postgres: schema `kb` for notes/tags/links/time, `kb.note_chunks` with a `vector(1024)` column (pgvector) |
| Embedding model | `databricks-gte-large-en` (1024 dims, same as the template) |
| Chat model | `databricks-meta-llama-3-3-70b-instruct` (available on Free Edition; the template default is not) |
| How is the model called? | Workspace Model Serving, OpenAI-compatible `/serving-endpoints`, with the app's own credentials |
| "Reseeds in real time" | Saving a note re-chunks and re-embeds **that note only**, in the same request; the UI shows the index status |
| Interconnected notes | `[[Note title]]` wiki links in markdown, plus explicit "supersedes" links between instruction versions; backlinks shown on each note |
| Time tracking | Per-note start/stop timer and manual minutes, stored as `kb.time_entries` |
| Prioritization | Priority (critical/high/normal/low) and an optional due time; list sorts by priority then due |
| Auth | Databricks Apps SSO; the user is the `x-forwarded-email` header (template `auth.ts`) |
| Security | Keep the template's CSP, CSRF origin check and markdown link hardening |

## Plans

1. [plans/01-data-model.md](plans/01-data-model.md): Lakebase schema for notes, tags, links, time entries, chunks, reviews
2. [plans/02-notes-api.md](plans/02-notes-api.md): REST API for notes, tags, links, time, priority
3. [plans/03-rag-pipeline.md](plans/03-rag-pipeline.md): chunking, real-time re-embedding, retrieval with version precedence, cited answers (from RAG_TEMPLATE.md)
4. [plans/04-ui.md](plans/04-ui.md): markdown editor and preview, tag picker, links panel, timer, assistant panel, handoff review
5. [plans/05-deploy-and-test.md](plans/05-deploy-and-test.md): bundle config, permissions, deploy, test fixtures and the demo script

## Build checklist

- [x] Quest 4 baseline: Lakebase todo app deployed
- [x] RAG_TEMPLATE.md copied from DevHub (rag-chat, "Copy Prompt")
- [x] Plans written in `plans/`
- [x] Data model and migrations (`server/lib/kb-store.ts`)
- [x] Notes, tags, links, time and priority API (`server/routes/notes-routes.ts`)
- [x] Real-time reseed of a saved note (`server/lib/indexer.ts`)
- [x] Retrieval with version precedence and citations (`server/lib/retrieval.ts`, `server/routes/chat-routes.ts`)
- [x] Markdown editor with live rendered preview
- [x] Tag creation and tagging
- [x] Wiki links, backlinks and "supersedes" links
- [x] Timer and priority
- [x] RAG assistant panel with sources
- [x] Handoff review saved to Lakebase
- [x] Synthetic seed notes (`server/lib/kb-seed.ts`)
- [x] Deployed to the workspace with the CLI
- [ ] 3 to 5 minute demo video on YouTube
- [ ] Databricks Community post
