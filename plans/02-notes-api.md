# 02 · Notes API

Depends on: 01. Used by: 04.

All routes need the Databricks Apps user (`x-forwarded-email`, `local-dev-user` locally). Bodies are validated with zod.

| Method | Path | What it does |
|---|---|---|
| GET | `/api/notes?q=&tag=&type=&priority=&status=` | List notes (newest version flag, tags, minutes tracked), sorted by priority, then due, then updated |
| POST | `/api/notes` | Create a note, then index it (plan 03) |
| GET | `/api/notes/:id` | One note with tags, outgoing links, backlinks, versions of the same `doc_key`, time total, running timer |
| PATCH | `/api/notes/:id` | Update fields, rebuild wiki links, re-index the note |
| DELETE | `/api/notes/:id` | Delete (chunks, links, tags cascade) |
| POST | `/api/notes/:id/new-version` | Copy an instruction into version n+1 and add a `supersedes` link |
| GET/POST | `/api/tags` | List with counts / create a tag |
| DELETE | `/api/tags/:id` | Delete a tag |
| PUT | `/api/notes/:id/tags` | Set the note's tags (ids or new names; new names are created) |
| POST | `/api/notes/:id/timer/start`, `/timer/stop` | Start or stop the user's timer on the note |
| POST | `/api/notes/:id/time` | Add manual minutes |
| POST | `/api/reindex` | Re-embed every note (admin recovery) |
| GET | `/api/handoff` | Current instructions (latest version per `doc_key`), open logs, resolved in the last 24 h |
| GET/POST | `/api/handoff/reviews` | List / save a handoff review |

Wiki links: `[[Exact title]]` resolves case-insensitively to a note; unknown titles are returned as `unresolved` so the editor can offer to create them.
