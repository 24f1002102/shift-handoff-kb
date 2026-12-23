// Real-time reseed (plan 03): re-chunk and re-embed one note when it is saved.
// Original code, Apache-2.0.
import { WorkspaceClient } from '@databricks/sdk-experimental';
import type { AppKitWithLakebase } from './kb-store';

const workspaceClient = new WorkspaceClient(
  process.env.DATABRICKS_CONFIG_PROFILE ? { profile: process.env.DATABRICKS_CONFIG_PROFILE } : {}
);
const EMBEDDING_ENDPOINT = () => process.env.DATABRICKS_EMBEDDING_ENDPOINT || 'databricks-gte-large-en';
const MAX_CHUNK = 900;

export async function embedMany(texts: string[]): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 16) {
    const batch = texts.slice(i, i + 16);
    const result = await workspaceClient.servingEndpoints.query({ name: EMBEDDING_ENDPOINT(), input: batch });
    const data = [...(result.data ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    if (data.length !== batch.length) throw new Error(`embedding endpoint returned ${data.length} of ${batch.length}`);
    for (const d of data) out.push(d.embedding as number[]);
  }
  return out;
}

export async function embedOne(text: string): Promise<number[]> {
  return (await embedMany([text]))[0];
}

/** Split markdown on headings and blank lines, then pack blocks up to MAX_CHUNK characters. */
export function chunkMarkdown(md: string): string[] {
  const blocks: string[] = [];
  let cur: string[] = [];
  for (const line of md.replace(/\r\n/g, '\n').split('\n')) {
    if (/^#{1,6}\s/.test(line) && cur.length) {
      blocks.push(cur.join('\n'));
      cur = [];
    }
    cur.push(line);
  }
  if (cur.length) blocks.push(cur.join('\n'));
  const paras = blocks.flatMap((b) => b.split(/\n{2,}/)).map((p) => p.trim()).filter(Boolean);
  const chunks: string[] = [];
  let acc = '';
  for (const p of paras) {
    const piece = p.length > MAX_CHUNK ? p.match(new RegExp(`[\\s\\S]{1,${MAX_CHUNK}}`, 'g'))! : [p];
    for (const part of piece) {
      if (acc && acc.length + part.length + 2 > MAX_CHUNK) {
        chunks.push(acc);
        acc = '';
      }
      acc = acc ? `${acc}\n\n${part}` : part;
    }
  }
  if (acc) chunks.push(acc);
  return chunks.length ? chunks : [''];
}

interface NoteForIndex {
  id: string;
  title: string;
  body_md: string;
  note_type: string;
  status: string | null;
  doc_key: string | null;
  version: number;
  priority: string;
  tags: string[];
}

export function chunkHeader(n: NoteForIndex) {
  const parts = [`Note: ${n.title}`, `type: ${n.note_type}`];
  if (n.doc_key) parts.push(`instruction: ${n.doc_key} v${n.version}`);
  if (n.status) parts.push(`status: ${n.status}`);
  parts.push(`priority: ${n.priority}`);
  if (n.tags.length) parts.push(`tags: ${n.tags.join(', ')}`);
  return parts.join(' | ');
}

async function loadNote(appkit: AppKitWithLakebase, noteId: string): Promise<NoteForIndex | null> {
  const { rows } = await appkit.lakebase.query(
    `SELECT n.id, n.title, n.body_md, n.note_type, n.status, n.doc_key, n.version, n.priority,
            COALESCE(array_agg(t.name ORDER BY t.name) FILTER (WHERE t.name IS NOT NULL), '{}') AS tags
     FROM kb.notes n
     LEFT JOIN kb.note_tags nt ON nt.note_id = n.id
     LEFT JOIN kb.tags t ON t.id = nt.tag_id
     WHERE n.id = $1 GROUP BY n.id`,
    [noteId]
  );
  return (rows[0] as unknown as NoteForIndex) ?? null;
}

/** Re-embed one note. Returns the number of chunks written. Errors are stored on the note. */
export async function indexNote(appkit: AppKitWithLakebase, noteId: string): Promise<number> {
  const note = await loadNote(appkit, noteId);
  if (!note) return 0;
  try {
    const header = chunkHeader(note);
    const bodies = chunkMarkdown(note.body_md);
    const texts = bodies.map((b) => `${header}\n\n${b}`.trim());
    const embeddings = await embedMany(texts);
    await appkit.lakebase.query('DELETE FROM kb.note_chunks WHERE note_id = $1', [noteId]);
    for (let i = 0; i < texts.length; i++) {
      await appkit.lakebase.query(
        `INSERT INTO kb.note_chunks (note_id, chunk_index, content, embedding) VALUES ($1, $2, $3, $4::public.vector)`,
        [noteId, i, texts[i], JSON.stringify(embeddings[i])]
      );
    }
    await appkit.lakebase.query(
      `UPDATE kb.notes SET index_status = 'indexed', indexed_at = NOW(), index_error = NULL WHERE id = $1`,
      [noteId]
    );
    return texts.length;
  } catch (err) {
    const msg = (err as Error).message?.slice(0, 500) ?? 'unknown error';
    console.error('[indexer]', noteId, msg);
    await appkit.lakebase.query(`UPDATE kb.notes SET index_status = 'failed', index_error = $2 WHERE id = $1`, [
      noteId,
      msg,
    ]);
    throw err;
  }
}

export async function indexAll(appkit: AppKitWithLakebase) {
  const { rows } = await appkit.lakebase.query('SELECT id FROM kb.notes ORDER BY created_at');
  let ok = 0;
  for (const r of rows) {
    try {
      await indexNote(appkit, r.id as string);
      ok++;
    } catch {
      /* stored on the note */
    }
  }
  return { total: rows.length, indexed: ok };
}
