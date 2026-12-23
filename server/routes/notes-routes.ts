// Notes, tags, links, time tracking, versions and handoff reviews (plan 02).
// Original code, Apache-2.0.
import type { Request, Response } from 'express';
import { z } from 'zod';
import { authenticateUser } from '../lib/auth';
import { NOTE_TYPES, PRIORITIES, STATUSES, type AppKitWithLakebase } from '../lib/kb-store';
import { indexAll, indexNote } from '../lib/indexer';

const NoteBody = z.object({
  title: z.string().trim().min(1).max(200),
  body_md: z.string().max(50000).default(''),
  note_type: z.enum(NOTE_TYPES).default('general'),
  status: z.enum(STATUSES).nullable().optional(),
  doc_key: z.string().trim().max(80).nullable().optional(),
  version: z.number().int().min(1).max(999).optional(),
  effective_from: z.string().datetime({ offset: true }).nullable().optional(),
  priority: z.enum(PRIORITIES).default('normal'),
  due_at: z.string().datetime({ offset: true }).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
});
// No defaults on PATCH: a field that is not sent must stay unchanged.
const NotePatch = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  body_md: z.string().max(50000).optional(),
  note_type: z.enum(NOTE_TYPES).optional(),
  status: z.enum(STATUSES).nullable().optional(),
  doc_key: z.string().trim().max(80).nullable().optional(),
  version: z.number().int().min(1).max(999).optional(),
  effective_from: z.string().datetime({ offset: true }).nullable().optional(),
  priority: z.enum(PRIORITIES).optional(),
  due_at: z.string().datetime({ offset: true }).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
});
const TagBody = z.object({ name: z.string().trim().min(1).max(40), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional() });
const ReviewBody = z.object({
  question: z.string().max(5000).nullable().optional(),
  answer: z.string().max(20000).nullable().optional(),
  cited: z.array(z.record(z.string(), z.unknown())).max(50).default([]),
  open_items_ack: z.array(z.string().uuid()).max(200).default([]),
  decision: z.enum(['accept', 'hold']),
  comment: z.string().max(5000).nullable().optional(),
});

const uuid = z.string().uuid();
const TAG_COLORS = ['#FF3621', '#0B2026', '#1B7F5C', '#3A5BA0', '#B8860B', '#8E3B8E', '#4F6D7A'];

type Handler = (req: Request, res: Response, user: string) => Promise<void>;
const wrap = (fn: Handler) => async (req: Request, res: Response) => {
  const user = authenticateUser(req, res);
  if (!user) return;
  try {
    await fn(req, res, user);
  } catch (err) {
    console.error(`[notes] ${req.method} ${req.path}`, (err as Error).message);
    if (!res.headersSent) res.status(500).json({ error: 'Request failed' });
  }
};

const NOTE_SELECT = `
  SELECT n.*,
    COALESCE((SELECT json_agg(json_build_object('id', t.id, 'name', t.name, 'color', t.color) ORDER BY t.name)
              FROM kb.note_tags nt JOIN kb.tags t ON t.id = nt.tag_id WHERE nt.note_id = n.id), '[]') AS tags,
    COALESCE((SELECT SUM(COALESCE(te.minutes, EXTRACT(EPOCH FROM (NOW() - te.started_at)) / 60))
              FROM kb.time_entries te WHERE te.note_id = n.id), 0)::float AS minutes_tracked,
    (SELECT MAX(v.version) FROM kb.notes v WHERE v.doc_key = n.doc_key
       AND (v.effective_from IS NULL OR v.effective_from <= NOW())) AS latest_version
  FROM kb.notes n`;

export function setupNotesRoutes(appkit: AppKitWithLakebase) {
  const q = (sql: string, params?: unknown[]) => appkit.lakebase.query(sql, params);

  async function setTags(noteId: string, names: string[]) {
    await q('DELETE FROM kb.note_tags WHERE note_id = $1', [noteId]);
    for (const raw of names) {
      const name = raw.trim().toLowerCase().replace(/\s+/g, '-');
      if (!name) continue;
      const color = TAG_COLORS[Math.abs([...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)) % TAG_COLORS.length];
      const { rows } = await q(
        `INSERT INTO kb.tags (name, color) VALUES ($1, $2)
         ON CONFLICT (lower(name)) DO UPDATE SET name = kb.tags.name RETURNING id`,
        [name, color]
      );
      await q('INSERT INTO kb.note_tags (note_id, tag_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [noteId, rows[0].id]);
    }
  }

  /** Rebuild wiki links from [[Title]] mentions. Returns titles that matched no note. */
  async function syncWikiLinks(noteId: string, body: string) {
    const titles = [...new Set([...body.matchAll(/\[\[([^\]\n]{1,200})\]\]/g)].map((m) => m[1].trim()))];
    await q(`DELETE FROM kb.note_links WHERE from_note = $1 AND kind = 'wiki'`, [noteId]);
    const unresolved: string[] = [];
    for (const title of titles) {
      // Prefer the latest version when several notes share a title.
      const { rows } = await q(
        `SELECT id FROM kb.notes WHERE lower(title) = lower($1) AND id <> $2 ORDER BY version DESC, updated_at DESC LIMIT 1`,
        [title, noteId]
      );
      if (rows[0]) {
        await q(`INSERT INTO kb.note_links (from_note, to_note, kind) VALUES ($1, $2, 'wiki') ON CONFLICT DO NOTHING`, [
          noteId,
          rows[0].id,
        ]);
      } else unresolved.push(title);
    }
    return unresolved;
  }

  async function getNote(id: string) {
    const { rows } = await q(`${NOTE_SELECT} WHERE n.id = $1`, [id]);
    if (!rows[0]) return null;
    const note = rows[0];
    const [out, back, versions, timer] = await Promise.all([
      q(
        `SELECT l.kind, n.id, n.title, n.note_type, n.version FROM kb.note_links l JOIN kb.notes n ON n.id = l.to_note
         WHERE l.from_note = $1 ORDER BY l.kind, n.title`,
        [id]
      ),
      q(
        `SELECT l.kind, n.id, n.title, n.note_type, n.version FROM kb.note_links l JOIN kb.notes n ON n.id = l.from_note
         WHERE l.to_note = $1 ORDER BY l.kind, n.title`,
        [id]
      ),
      note.doc_key
        ? q(`SELECT id, title, version, effective_from, updated_at FROM kb.notes WHERE doc_key = $1 ORDER BY version DESC`, [
            note.doc_key,
          ])
        : Promise.resolve({ rows: [] }),
      q(`SELECT id, user_id, started_at FROM kb.time_entries WHERE note_id = $1 AND ended_at IS NULL ORDER BY started_at DESC`, [
        id,
      ]),
    ]);
    const unresolved = [...String(note.body_md).matchAll(/\[\[([^\]\n]{1,200})\]\]/g)]
      .map((m) => m[1].trim())
      .filter((t) => !out.rows.some((r) => String(r.title).toLowerCase() === t.toLowerCase()));
    return {
      ...note,
      links: out.rows,
      backlinks: back.rows,
      versions: versions.rows,
      running_timers: timer.rows,
      unresolved_links: [...new Set(unresolved)],
    };
  }

  async function saveAndIndex(id: string, body: string | undefined, tags: string[] | undefined) {
    if (tags) await setTags(id, tags);
    if (body !== undefined) await syncWikiLinks(id, body);
    // Real-time reseed: embed this note now so the very next question sees the change.
    let indexError: string | null = null;
    try {
      await indexNote(appkit, id);
    } catch (e) {
      indexError = (e as Error).message;
    }
    return indexError;
  }

  appkit.server.extend((app) => {
    app.get(
      '/api/notes',
      wrap(async (req, res) => {
        const where: string[] = [];
        const params: unknown[] = [];
        const add = (sql: string, v: unknown) => {
          params.push(v);
          where.push(sql.replace('?', `$${params.length}`));
        };
        const { q: search, tag, type, priority, status, current } = req.query as Record<string, string | undefined>;
        if (search) add(`(n.title ILIKE ? OR n.body_md ILIKE $${params.length + 1})`, `%${search}%`);
        if (tag) add(`EXISTS (SELECT 1 FROM kb.note_tags nt JOIN kb.tags t ON t.id = nt.tag_id WHERE nt.note_id = n.id AND lower(t.name) = lower(?))`, tag);
        if (type && (NOTE_TYPES as readonly string[]).includes(type)) add('n.note_type = ?', type);
        if (priority && (PRIORITIES as readonly string[]).includes(priority)) add('n.priority = ?', priority);
        if (status && (STATUSES as readonly string[]).includes(status)) add('n.status = ?', status);
        const sql = `SELECT * FROM (${NOTE_SELECT}) n ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
          ${current === 'true' ? `${where.length ? 'AND' : 'WHERE'} (n.doc_key IS NULL OR n.version = n.latest_version)` : ''}
          ORDER BY CASE n.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
                   n.due_at NULLS LAST, n.updated_at DESC
          LIMIT 500`;
        const { rows } = await q(sql, params);
        res.json(rows.map(({ body_md, ...r }) => ({ ...r, excerpt: String(body_md).slice(0, 180) })));
      })
    );

    app.post(
      '/api/notes',
      wrap(async (req, res, user) => {
        const p = NoteBody.safeParse(req.body);
        if (!p.success) {
          res.status(400).json({ error: 'Invalid note', details: p.error.issues });
          return;
        }
        const d = p.data;
        const { rows } = await q(
          `INSERT INTO kb.notes (title, body_md, note_type, status, doc_key, version, effective_from, priority, due_at, created_by, updated_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10) RETURNING id`,
          [
            d.title,
            d.body_md,
            d.note_type,
            d.note_type === 'log' ? (d.status ?? 'open') : (d.status ?? null),
            d.doc_key || null,
            d.version ?? 1,
            d.effective_from ?? null,
            d.priority,
            d.due_at ?? null,
            user,
          ]
        );
        const id = rows[0].id as string;
        const indexError = await saveAndIndex(id, d.body_md, d.tags ?? []);
        res.status(201).json({ ...(await getNote(id)), index_error_now: indexError });
      })
    );

    app.get(
      '/api/notes/:id',
      wrap(async (req, res) => {
        if (!uuid.safeParse(req.params.id).success) {
          res.status(400).json({ error: 'Invalid id' });
          return;
        }
        const note = await getNote(req.params.id as string);
        if (!note) {
          res.status(404).json({ error: 'Note not found' });
          return;
        }
        res.json(note);
      })
    );

    app.patch(
      '/api/notes/:id',
      wrap(async (req, res, user) => {
        const id = req.params.id as string;
        const p = NotePatch.safeParse(req.body);
        if (!uuid.safeParse(id).success || !p.success) {
          res.status(400).json({ error: 'Invalid note update' });
          return;
        }
        const d = p.data;
        const cols: string[] = [];
        const params: unknown[] = [];
        for (const k of ['title', 'body_md', 'note_type', 'status', 'doc_key', 'version', 'effective_from', 'priority', 'due_at'] as const) {
          if (d[k] !== undefined) {
            params.push(k === 'doc_key' ? d[k] || null : d[k]);
            cols.push(`${k} = $${params.length}`);
          }
        }
        params.push(user);
        cols.push(`updated_by = $${params.length}`, 'updated_at = NOW()', "index_status = 'pending'");
        params.push(id);
        const { rows } = await q(`UPDATE kb.notes SET ${cols.join(', ')} WHERE id = $${params.length} RETURNING id`, params);
        if (!rows[0]) {
          res.status(404).json({ error: 'Note not found' });
          return;
        }
        const indexError = await saveAndIndex(id, d.body_md, d.tags);
        res.json({ ...(await getNote(id)), index_error_now: indexError });
      })
    );

    app.delete(
      '/api/notes/:id',
      wrap(async (req, res) => {
        const id = req.params.id as string;
        if (!uuid.safeParse(id).success) {
          res.status(400).json({ error: 'Invalid id' });
          return;
        }
        const { rows } = await q('DELETE FROM kb.notes WHERE id = $1 RETURNING id', [id]);
        if (!rows[0]) {
          res.status(404).json({ error: 'Note not found' });
          return;
        }
        res.status(204).send();
      })
    );

    app.post(
      '/api/notes/:id/new-version',
      wrap(async (req, res, user) => {
        const id = req.params.id as string;
        if (!uuid.safeParse(id).success) {
          res.status(400).json({ error: 'Invalid id' });
          return;
        }
        const { rows } = await q('SELECT * FROM kb.notes WHERE id = $1', [id]);
        const src = rows[0];
        if (!src) {
          res.status(404).json({ error: 'Note not found' });
          return;
        }
        const docKey = (src.doc_key as string) || String(src.title).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60);
        if (!src.doc_key) await q('UPDATE kb.notes SET doc_key = $1 WHERE id = $2', [docKey, id]);
        const max = await q('SELECT MAX(version) AS v FROM kb.notes WHERE doc_key = $1', [docKey]);
        const next = Number(max.rows[0].v ?? 1) + 1;
        const ins = await q(
          `INSERT INTO kb.notes (title, body_md, note_type, doc_key, version, effective_from, priority, created_by, updated_by)
           VALUES ($1,$2,'instruction',$3,$4,NOW(),$5,$6,$6) RETURNING id`,
          [src.title, src.body_md, docKey, next, src.priority, user]
        );
        const newId = ins.rows[0].id as string;
        await q(`INSERT INTO kb.note_links (from_note, to_note, kind) VALUES ($1, $2, 'supersedes') ON CONFLICT DO NOTHING`, [newId, id]);
        const tagRows = await q('SELECT t.name FROM kb.note_tags nt JOIN kb.tags t ON t.id = nt.tag_id WHERE nt.note_id = $1', [id]);
        await saveAndIndex(newId, src.body_md as string, tagRows.rows.map((r) => r.name as string));
        // The older version's chunk header changes nothing, but re-index keeps statuses honest.
        res.status(201).json(await getNote(newId));
      })
    );

    app.put(
      '/api/notes/:id/tags',
      wrap(async (req, res) => {
        const id = req.params.id as string;
        const p = z.object({ tags: z.array(z.string().trim().min(1).max(40)).max(20) }).safeParse(req.body);
        if (!uuid.safeParse(id).success || !p.success) {
          res.status(400).json({ error: 'Invalid tags' });
          return;
        }
        await saveAndIndex(id, undefined, p.data.tags);
        res.json(await getNote(id));
      })
    );

    app.get(
      '/api/tags',
      wrap(async (_req, res) => {
        const { rows } = await q(
          `SELECT t.id, t.name, t.color, COUNT(nt.note_id)::int AS note_count
           FROM kb.tags t LEFT JOIN kb.note_tags nt ON nt.tag_id = t.id GROUP BY t.id ORDER BY t.name`
        );
        res.json(rows);
      })
    );

    app.post(
      '/api/tags',
      wrap(async (req, res) => {
        const p = TagBody.safeParse(req.body);
        if (!p.success) {
          res.status(400).json({ error: 'Invalid tag' });
          return;
        }
        const name = p.data.name.toLowerCase().replace(/\s+/g, '-');
        const { rows } = await q(
          `INSERT INTO kb.tags (name, color) VALUES ($1, $2)
           ON CONFLICT (lower(name)) DO UPDATE SET color = EXCLUDED.color RETURNING id, name, color`,
          [name, p.data.color ?? TAG_COLORS[name.length % TAG_COLORS.length]]
        );
        res.status(201).json(rows[0]);
      })
    );

    app.delete(
      '/api/tags/:id',
      wrap(async (req, res) => {
        if (!uuid.safeParse(req.params.id).success) {
          res.status(400).json({ error: 'Invalid id' });
          return;
        }
        const { rows } = await q('DELETE FROM kb.tags WHERE id = $1 RETURNING id', [req.params.id]);
        res.status(rows[0] ? 204 : 404).send();
      })
    );

    app.post(
      '/api/notes/:id/timer/start',
      wrap(async (req, res, user) => {
        const id = req.params.id as string;
        if (!uuid.safeParse(id).success) {
          res.status(400).json({ error: 'Invalid id' });
          return;
        }
        const open = await q('SELECT id FROM kb.time_entries WHERE note_id = $1 AND user_id = $2 AND ended_at IS NULL', [id, user]);
        if (!open.rows[0]) await q('INSERT INTO kb.time_entries (note_id, user_id) VALUES ($1, $2)', [id, user]);
        res.json(await getNote(id));
      })
    );

    app.post(
      '/api/notes/:id/timer/stop',
      wrap(async (req, res, user) => {
        const id = req.params.id as string;
        if (!uuid.safeParse(id).success) {
          res.status(400).json({ error: 'Invalid id' });
          return;
        }
        await q(
          `UPDATE kb.time_entries SET ended_at = NOW(), minutes = ROUND((EXTRACT(EPOCH FROM (NOW() - started_at)) / 60)::numeric, 2)
           WHERE note_id = $1 AND user_id = $2 AND ended_at IS NULL`,
          [id, user]
        );
        res.json(await getNote(id));
      })
    );

    app.post(
      '/api/notes/:id/time',
      wrap(async (req, res, user) => {
        const id = req.params.id as string;
        const p = z.object({ minutes: z.number().positive().max(1440) }).safeParse(req.body);
        if (!uuid.safeParse(id).success || !p.success) {
          res.status(400).json({ error: 'Invalid time entry' });
          return;
        }
        await q(
          `INSERT INTO kb.time_entries (note_id, user_id, started_at, ended_at, minutes)
           VALUES ($1, $2, NOW() - make_interval(secs => $3 * 60), NOW(), $3)`,
          [id, user, p.data.minutes]
        );
        res.json(await getNote(id));
      })
    );

    app.post(
      '/api/reindex',
      wrap(async (_req, res) => {
        res.json(await indexAll(appkit));
      })
    );

    app.get(
      '/api/handoff',
      wrap(async (_req, res) => {
        const [current, open, resolved] = await Promise.all([
          q(`SELECT * FROM (${NOTE_SELECT}) n WHERE n.note_type = 'instruction' AND (n.doc_key IS NULL OR n.version = n.latest_version)
             ORDER BY n.title`),
          q(`SELECT * FROM (${NOTE_SELECT}) n WHERE n.note_type = 'log' AND n.status = 'open'
             ORDER BY CASE n.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, n.due_at NULLS LAST`),
          q(`SELECT * FROM (${NOTE_SELECT}) n WHERE n.note_type = 'log' AND n.status = 'resolved' AND n.updated_at > NOW() - INTERVAL '24 hours'
             ORDER BY n.updated_at DESC`),
        ]);
        res.json({ current_instructions: current.rows, open_items: open.rows, resolved_recently: resolved.rows });
      })
    );

    app.get(
      '/api/handoff/reviews',
      wrap(async (_req, res) => {
        const { rows } = await q('SELECT * FROM kb.handoff_reviews ORDER BY created_at DESC LIMIT 50');
        res.json(rows);
      })
    );

    app.post(
      '/api/handoff/reviews',
      wrap(async (req, res, user) => {
        const p = ReviewBody.safeParse(req.body);
        if (!p.success) {
          res.status(400).json({ error: 'Invalid review' });
          return;
        }
        const d = p.data;
        const { rows } = await q(
          `INSERT INTO kb.handoff_reviews (reviewer, question, answer, cited, open_items_ack, decision, comment)
           VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
          [user, d.question ?? null, d.answer ?? null, JSON.stringify(d.cited), JSON.stringify(d.open_items_ack), d.decision, d.comment ?? null]
        );
        res.status(201).json(rows[0]);
      })
    );
  });
}
