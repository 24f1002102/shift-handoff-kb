# 05 · Deploy and test

Depends on: 01-04.

## Bundle
- `databricks.yml`: app `myfirstdatabricksapp`, Lakebase `postgres` resource with `CAN_CONNECT_AND_CREATE`, plus two `serving_endpoint` resources with `CAN_QUERY` (chat model and embeddings) so the app's service principal can call them.
- `app.yaml`: `DATABRICKS_ENDPOINT=databricks-meta-llama-3-3-70b-instruct`, `DATABRICKS_EMBEDDING_ENDPOINT=databricks-gte-large-en`, `DISABLE_REMOTE_SERVING=true`.

## Database permissions
Locally the tables belong to the developer's role. The deployed app runs as its service principal, so it must own or be granted the `kb` and `chat` schemas. Fix: let the deployed app create its own schemas on first start (fresh schemas), or grant `ALL` on the schemas and tables to the app's service principal role.

## Deploy
`databricks apps deploy` (from WSL, or from Windows with `--skip-validation` when Smart App Control blocks native modules; the platform builds the app).

## Test on the deployed URL
1. Notes list loads with the seed notes.
2. Create a note with a tag and a `[[link]]`; the preview renders headings, lists, tables, code.
3. F-precedence, F-reseed, F-unsupported, F-trace from plan 03.
4. Start and stop the timer; the total updates.
5. Save a handoff review; it is listed after reload.
6. Check `databricks apps logs myfirstdatabricksapp` for errors.

## Demo video (3 to 5 min)
Problem (15 s) → notes with markdown preview and tags → interconnected notes and versions → assistant answer with citations and the superseded v1 → edit note, ask again (real-time reseed) → time tracking and priority → handoff review sign-off → architecture slide (Apps, Lakebase + pgvector, Model Serving).
