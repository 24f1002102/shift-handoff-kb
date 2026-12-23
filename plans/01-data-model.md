# 01 · Data model (Lakebase Postgres)

Depends on: nothing. Used by: 02, 03, 04.

Everything lives in the `databricks_postgres` database of the `myfirstdatabricksapp` Lakebase project, branch `production`.
Tables are created idempotently on startup (`CREATE ... IF NOT EXISTS`), like the template's `setupRagTables`.

## Schema `kb`

| Table | Columns (main) | Notes |
|---|---|---|
| `notes` | `id uuid pk`, `title text`, `body_md text`, `note_type text` (instruction, log, evidence, general), `status text` (open, resolved; logs only), `doc_key text`, `version int`, `effective_from timestamptz`, `priority text` (critical, high, normal, low), `due_at timestamptz`, `created_by`, `updated_by`, `created_at`, `updated_at`, `indexed_at`, `index_status` (pending, indexed, failed), `index_error` | `doc_key` + `version` identify an instruction version |
| `tags` | `id uuid pk`, `name text unique (case-insensitive)`, `color text` | Tags also carry line and area labels (e.g. `line-3`, `sealing`) |
| `note_tags` | `note_id`, `tag_id`, pk on both, cascade delete | |
| `note_links` | `from_note`, `to_note`, `kind` (wiki, supersedes), pk on all three | `wiki` links are rebuilt from `[[Title]]` on every save |
| `time_entries` | `id`, `note_id`, `user_id`, `started_at`, `ended_at`, `minutes` | An open timer is a row with `ended_at IS NULL` |
| `note_chunks` | `id uuid`, `note_id` (cascade), `chunk_index`, `content`, `embedding vector(1024)` | pgvector, cosine distance `<=>` |
| `handoff_reviews` | `id`, `reviewer`, `question`, `answer`, `cited` jsonb, `open_items_ack` jsonb, `decision` (accept, hold), `comment`, `created_at` | The supervisor's sign-off |

pgvector: reuse the template's schema lookup so the `vector` type and `<=>` operator are schema-qualified.

## Schemas kept from earlier work
- `app.todos` (Quest 4 todo routes, still mounted at `/api/lakebase/todos`)
- `chat.chats`, `chat.messages` (template chat history)
