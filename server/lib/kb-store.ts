// Shift Handoff KB: Lakebase schema (plan 01). Original code, Apache-2.0.
import type { Application } from 'express';

export interface AppKitWithLakebase {
  lakebase: {
    query(text: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  };
  server: {
    extend(fn: (app: Application) => void): void;
  };
}

export const NOTE_TYPES = ['instruction', 'log', 'evidence', 'general'] as const;
export const PRIORITIES = ['critical', 'high', 'normal', 'low'] as const;
export const STATUSES = ['open', 'resolved'] as const;

// Quoted schema that holds pgvector, resolved at startup (same approach as the
// template's rag-store, because CREATE EXTENSION may land outside `public`).
let vectorSchema = 'public';
export const vec = () => `${vectorSchema}.vector`;
export const cosineOp = () => `OPERATOR(${vectorSchema}.<=>)`;

async function ensureVector(appkit: AppKitWithLakebase) {
  try {
    await appkit.lakebase.query('CREATE EXTENSION IF NOT EXISTS vector');
  } catch (err) {
    if ((err as { code?: string }).code !== '42501') throw err;
    console.log('[kb] no privilege to create pgvector; assuming it exists');
  }
  const { rows } = await appkit.lakebase.query(
    `SELECT quote_ident(n.nspname) AS schema, has_schema_privilege(n.oid, 'USAGE') AS usable
     FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
     WHERE e.extname = 'vector'`
  );
  if (rows.length === 0) throw new Error('[kb] pgvector is not installed in this database');
  const { schema, usable } = rows[0] as { schema: string; usable: boolean };
  if (!usable) throw new Error(`[kb] pgvector schema ${schema} is not usable by this role`);
  vectorSchema = schema;
}

export async function setupKbTables(appkit: AppKitWithLakebase) {
  await ensureVector(appkit);
  const q = (sql: string) => appkit.lakebase.query(sql);
  await q('CREATE SCHEMA IF NOT EXISTS kb');
  await q(`CREATE TABLE IF NOT EXISTS kb.notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title TEXT NOT NULL,
    body_md TEXT NOT NULL DEFAULT '',
    note_type TEXT NOT NULL DEFAULT 'general' CHECK (note_type IN ('instruction','log','evidence','general')),
    status TEXT CHECK (status IN ('open','resolved')),
    doc_key TEXT,
    version INT NOT NULL DEFAULT 1,
    effective_from TIMESTAMPTZ,
    priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('critical','high','normal','low')),
    due_at TIMESTAMPTZ,
    created_by TEXT NOT NULL,
    updated_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    indexed_at TIMESTAMPTZ,
    index_status TEXT NOT NULL DEFAULT 'pending',
    index_error TEXT
  )`);
  await q('CREATE INDEX IF NOT EXISTS idx_notes_doc_key ON kb.notes (doc_key, version DESC)');
  await q(`CREATE TABLE IF NOT EXISTS kb.tags (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#0B2026',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await q('CREATE UNIQUE INDEX IF NOT EXISTS idx_tags_name ON kb.tags (lower(name))');
  await q(`CREATE TABLE IF NOT EXISTS kb.note_tags (
    note_id UUID NOT NULL REFERENCES kb.notes(id) ON DELETE CASCADE,
    tag_id UUID NOT NULL REFERENCES kb.tags(id) ON DELETE CASCADE,
    PRIMARY KEY (note_id, tag_id)
  )`);
  await q(`CREATE TABLE IF NOT EXISTS kb.note_links (
    from_note UUID NOT NULL REFERENCES kb.notes(id) ON DELETE CASCADE,
    to_note UUID NOT NULL REFERENCES kb.notes(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('wiki','supersedes')),
    PRIMARY KEY (from_note, to_note, kind)
  )`);
  await q(`CREATE TABLE IF NOT EXISTS kb.time_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    note_id UUID NOT NULL REFERENCES kb.notes(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at TIMESTAMPTZ,
    minutes NUMERIC(8,2)
  )`);
  await q(`CREATE TABLE IF NOT EXISTS kb.note_chunks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    note_id UUID NOT NULL REFERENCES kb.notes(id) ON DELETE CASCADE,
    chunk_index INT NOT NULL,
    content TEXT NOT NULL,
    embedding ${vec()}(1024) NOT NULL
  )`);
  await q('CREATE INDEX IF NOT EXISTS idx_chunks_note ON kb.note_chunks (note_id)');
  await q(`CREATE TABLE IF NOT EXISTS kb.handoff_reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reviewer TEXT NOT NULL,
    question TEXT,
    answer TEXT,
    cited JSONB NOT NULL DEFAULT '[]',
    open_items_ack JSONB NOT NULL DEFAULT '[]',
    decision TEXT NOT NULL CHECK (decision IN ('accept','hold')),
    comment TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
}
