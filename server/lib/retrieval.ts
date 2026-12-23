// Retrieval with version precedence (plan 03). Original code, Apache-2.0.
import { cosineOp, vec, type AppKitWithLakebase } from './kb-store';
import { embedOne } from './indexer';

export interface Source {
  ref: string; // "S1"
  chunk_id: string;
  note_id: string;
  title: string;
  note_type: string;
  status: string | null;
  doc_key: string | null;
  version: number;
  latest_version: number | null;
  similarity: number;
  content: string;
  superseded: boolean;
}

const SIM_FLOOR = Number(process.env.RAG_SIM_FLOOR ?? 0.55);
const CANDIDATES = 12;
const MAX_CONTEXT = 6;
const REL_WINDOW = Number(process.env.RAG_REL_WINDOW ?? 0.12);

export async function retrieve(appkit: AppKitWithLakebase, question: string) {
  const embedding = await embedOne(question);
  const { rows } = await appkit.lakebase.query(
    `WITH current AS (
       SELECT doc_key, MAX(version) AS latest_version
       FROM kb.notes
       WHERE doc_key IS NOT NULL AND (effective_from IS NULL OR effective_from <= NOW())
       GROUP BY doc_key
     )
     SELECT c.id AS chunk_id, c.content, n.id AS note_id, n.title, n.note_type, n.status, n.doc_key, n.version,
            cur.latest_version,
            1 - (c.embedding ${cosineOp()} $1::${vec()}) AS similarity
     FROM kb.note_chunks c
     JOIN kb.notes n ON n.id = c.note_id
     LEFT JOIN current cur ON cur.doc_key = n.doc_key
     ORDER BY c.embedding ${cosineOp()} $1::${vec()}
     LIMIT $2`,
    [JSON.stringify(embedding), CANDIDATES]
  );

  const all = rows.map((r) => {
    const latest = r.latest_version == null ? null : Number(r.latest_version);
    const version = Number(r.version);
    return {
      chunk_id: r.chunk_id as string,
      note_id: r.note_id as string,
      title: r.title as string,
      note_type: r.note_type as string,
      status: (r.status as string) ?? null,
      doc_key: (r.doc_key as string) ?? null,
      version,
      latest_version: latest,
      similarity: Number(r.similarity),
      content: r.content as string,
      superseded: r.doc_key != null && latest != null && version < latest,
    };
  });

  // Keep chunks above the absolute floor and close to the best match, so weakly
  // related notes don't crowd the context.
  const best = all.find((s) => !s.superseded)?.similarity ?? 0;
  const cutoff = Math.max(SIM_FLOOR, best - REL_WINDOW);
  const usable = all.filter((s) => !s.superseded && s.similarity >= cutoff).slice(0, MAX_CONTEXT);
  // Superseded versions are shown to the user (greyed out) but never given to the model.
  const seen = new Set<string>();
  const superseded = all
    .filter((s) => s.superseded && s.similarity >= cutoff)
    .filter((s) => (seen.has(s.note_id) ? false : (seen.add(s.note_id), true)))
    .slice(0, 3);

  const sources: Source[] = [
    ...usable.map((s, i) => ({ ...s, ref: `S${i + 1}` })),
    ...superseded.map((s) => ({ ...s, ref: '' })),
  ];
  return { sources, usableCount: usable.length, bestSimilarity: all[0]?.similarity ?? 0 };
}

export function buildContext(sources: Source[]) {
  return sources
    .filter((s) => s.ref)
    .map((s) => {
      const meta = [s.note_type, s.doc_key ? `${s.doc_key} v${s.version} (current)` : null, s.status]
        .filter(Boolean)
        .join(', ');
      return `[${s.ref}] "${s.title}" (${meta})\n${s.content}`;
    })
    .join('\n\n---\n\n');
}

export const SYSTEM_PROMPT = `You are the Shift Handoff assistant for a packaging line.
Answer ONLY from the numbered sources below. They are the supervisors' own notes.
Rules:
- Cite every fact with its source tag, like [S1] or [S2][S3]. Never invent a tag.
- Instructions marked "(current)" are the version in force. Older versions were removed on purpose; never quote them from memory.
- If the sources do not answer the question, say "The notes don't cover this." and stop.
- For handoff questions, list open items (status: open) separately from resolved ones.
- Be brief: short paragraphs or bullet points. Use markdown.`;

export const INSUFFICIENT = 'Insufficient evidence in the notes to answer this. Try rephrasing, or add a note that covers it.';
