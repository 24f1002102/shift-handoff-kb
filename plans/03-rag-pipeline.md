# 03 · RAG pipeline

Depends on: 01, 02. Based on `RAG_TEMPLATE.md` (DevHub rag-chat): pgvector in Lakebase, `databricks-gte-large-en` embeddings, Model Serving generation, streamed answers, chat history in `chat.messages`.

## What changes from the template

| Template | This app |
|---|---|
| Seeds Wikipedia on startup | Seeds synthetic shift notes once (only if `kb.notes` is empty) |
| `rag.documents`, one table for all text | `kb.note_chunks`, linked to the note, so one note can be re-embedded alone |
| Re-seed by env flag | **Real time**: every create/update re-chunks and re-embeds that note in the same request |
| Top-k by similarity | Top-k by similarity, then **version precedence** |
| Sources shown as raw chunks | Sources carry note title, type, version, status and a link to open the note |

## Chunking
Split the markdown on headings and blank lines, pack to ~900 characters. Each chunk is prefixed with a header line so retrieval sees context:
`Note: <title> | type: <type> | version: v<n> | status: <status> | tags: a, b`.

## Retrieval
1. Embed the question (same endpoint).
2. pgvector top 12 by cosine similarity, joined to the note.
3. Version precedence: for chunks whose note has a `doc_key`, keep only the latest version (highest `version` with `effective_from <= now()`). Older ones are returned to the UI as `superseded` and left out of the prompt.
4. Drop chunks under the similarity floor (0.55, tuned on the fixtures). Keep at most 6.
5. If nothing is left: answer "Insufficient evidence in the notes" without calling the model.

## Generation
System prompt: answer only from the numbered sources, cite as `[S1]`, say when the notes don't cover it, list open items when asked about handoff.
Model: `databricks-meta-llama-3-3-70b-instruct` through `/serving-endpoints` (OpenAI-compatible) with `streamText`. The sources go to the client first as a `data-sources` part, like the template.

## Fixtures (checked on the deployed app)
- F-precedence: "What is the case-seal temperature for Line 3?" must answer from v2 and show v1 as superseded.
- F-reseed: edit v2, ask again, the answer changes.
- F-unsupported: "What is the canteen menu?" gives "Insufficient evidence".
- F-trace: every `[S#]` in the answer matches a listed source.
