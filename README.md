# Shift Handoff KB

A knowledge-base note app for packaging-line shift handoffs, built on **Databricks Apps + AppKit**, **Lakebase Postgres with pgvector**, and **Model Serving**. Built for Databricks AppQuest (Quest 5), on top of the Quest 4 Lakebase starter, with the DevHub [rag-chat](https://developers.databricks.com/templates/rag-chat) template as the RAG base.

> All data in this repo and in the demo is synthetic.

## The problem

At shift change, the incoming supervisor needs one answer: **which instruction applies now, and what is still open?** Notes pile up: instructions get new versions, shift logs stay open, evidence sits in other notes. A plain RAG chat can quote an old version, because the old version can be *more* similar to the question than the new one.

## What it does

| Feature | How |
|---|---|
| **Markdown editor + live preview** | Write / Split / Preview; tables, task lists, code; rendered with the template's hardened markdown renderer |
| **Tagging** | Create tags inline (Enter), tag notes, filter by tag |
| **Interconnected notes** | `[[Note title]]` wiki links (clickable in the preview), backlinks, unresolved links you can turn into notes, and "supersedes" links between instruction versions |
| **RAG assistant that knows your notes** | pgvector top-k in Lakebase → **version precedence** (only the current version of each instruction reaches the model; older ones are shown as "superseded, not used") → Llama 3.3 70B answers with `[S1]` citations; each citation jumps to its source |
| **Real-time reseed** | Saving a note re-chunks and re-embeds *that note* in the same request (~1 s), so the very next question sees the change |
| **Insufficient evidence** | If nothing in the notes is close enough, the app says so and does not call the model |
| **Time tracking** | Per-note start/stop timer, quick "+15 min", totals in the list |
| **Prioritization** | Critical / high / normal / low with due times; the list sorts by priority, then due |
| **Handoff review** | Current instructions, open items to acknowledge, assistant answer attached, Accept/Hold sign-off saved to Lakebase |
| Quest 4 todos | The original Lakebase todo CRUD is kept at `/todos` |

## Architecture

```
Browser (React + AppKit UI)
   │  SSO via Databricks Apps (x-forwarded-email)
   ▼
AppKit server (Express)  ── notes / tags / links / time / reviews API
   │                      └─ /api/chat (AI SDK stream)
   ├─► Lakebase Postgres (databricks_postgres)
   │     kb.notes, kb.tags, kb.note_tags, kb.note_links, kb.time_entries,
   │     kb.note_chunks (vector(1024), pgvector cosine), kb.handoff_reviews,
   │     chat.chats, chat.messages, app.todos
   ├─► Model Serving: databricks-gte-large-en (embeddings)
   └─► Model Serving: databricks-meta-llama-3-3-70b-instruct (answers)
```

Key files: `server/lib/kb-store.ts` (schema), `server/lib/indexer.ts` (chunk + embed one note), `server/lib/retrieval.ts` (pgvector search + version precedence + prompt), `server/routes/notes-routes.ts` (API), `server/routes/chat-routes.ts` (streamed, cited answers), `client/src/pages/NotesPage.tsx`, `client/src/pages/HandoffPage.tsx`, `client/src/components/Assistant.tsx`.
How it was planned: `PLAN.md`, `plans/01`–`05`, and `RAG_TEMPLATE.md` (the DevHub prompt).

## Try it

1. Ask: *"What is the current case-seal glue temperature on Line 3?"* → 165 °C from **v2**, with v1 listed as superseded.
2. Open *Line 3 case sealer settings (v2)*, change 165 °C to 160 °C, **Save**, ask again → the answer changes.
3. Ask: *"What is on the canteen menu?"* → "Insufficient evidence".
4. Handoff review → acknowledge the open items → Accept → the review is listed with its sources.

## Run it yourself

Prerequisites: Databricks CLI ≥ 1.0 authenticated to a workspace (`databricks auth login`), Node 22+, a Lakebase project.

```bash
databricks apps init --name my-handoff-kb --features=lakebase --package-manager npm   # or clone this repo
# point databricks.yml at your Lakebase branch/database, then:
npm install
npm run dev            # local, http://localhost:8000
databricks apps deploy # deploys to your workspace
```

On the first start the app creates its tables, enables pgvector, and seeds 10 synthetic notes. Settings (`app.yaml`): `DATABRICKS_ENDPOINT`, `DATABRICKS_EMBEDDING_ENDPOINT`, optional `RAG_SIM_FLOOR` (default 0.55) and `RAG_REL_WINDOW` (default 0.12).

Note for reviewers: Databricks Apps require a workspace sign-in (no anonymous access), and Free Edition stops apps after 24 hours. The demo video shows the full flow: https://youtu.be/nd2dMK3_a18

## Built with AI agents

Planned and built with **Claude Code** (Anthropic) using the Databricks CLI and the DevHub RAG template prompt, following the quest's plan → build loop: `PLAN.md` → plans in `plans/` → implementation → deploy with `databricks apps deploy` → test on the deployed URL.

## License

- Original code: Apache License 2.0 (`LICENSE`).
- Files derived from the Databricks AppKit starter and the `databricks/app-templates` rag-chat template are under the Databricks license (`LICENSE-DATABRICKS`, `NOTICE-DATABRICKS`); modified files say so in their header.
