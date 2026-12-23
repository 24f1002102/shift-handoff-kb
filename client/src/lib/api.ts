// Typed API helpers for the Shift Handoff KB. Original code, Apache-2.0.
export type NoteType = 'instruction' | 'log' | 'evidence' | 'general';
export type Priority = 'critical' | 'high' | 'normal' | 'low';
export type Status = 'open' | 'resolved';

export interface Tag {
  id: string;
  name: string;
  color: string;
  note_count?: number;
}

export interface LinkRef {
  kind: 'wiki' | 'supersedes';
  id: string;
  title: string;
  note_type: NoteType;
  version: number;
}

export interface NoteSummary {
  id: string;
  title: string;
  note_type: NoteType;
  status: Status | null;
  doc_key: string | null;
  version: number;
  latest_version: number | null;
  effective_from: string | null;
  priority: Priority;
  due_at: string | null;
  updated_at: string;
  updated_by: string;
  created_at: string;
  indexed_at: string | null;
  index_status: 'pending' | 'indexed' | 'failed';
  index_error: string | null;
  tags: Tag[];
  minutes_tracked: number;
  excerpt?: string;
  body_md?: string;
}

export interface Note extends NoteSummary {
  body_md: string;
  links: LinkRef[];
  backlinks: LinkRef[];
  versions: { id: string; title: string; version: number; effective_from: string | null; updated_at: string }[];
  running_timers: { id: string; user_id: string; started_at: string }[];
  unresolved_links: string[];
  index_error_now?: string | null;
}

export interface NoteInput {
  title: string;
  body_md: string;
  note_type: NoteType;
  status?: Status | null;
  doc_key?: string | null;
  priority: Priority;
  due_at?: string | null;
  tags: string[];
}

export interface RagSource {
  ref: string;
  chunk_id: string;
  note_id: string;
  title: string;
  note_type: NoteType;
  status: Status | null;
  doc_key: string | null;
  version: number;
  latest_version: number | null;
  similarity: number;
  content: string;
  superseded: boolean;
  reason?: 'similar' | 'open-item';
}

export interface HandoffSummary {
  current_instructions: NoteSummary[];
  open_items: NoteSummary[];
  resolved_recently: NoteSummary[];
}

export interface HandoffReview {
  id: string;
  reviewer: string;
  question: string | null;
  answer: string | null;
  cited: Record<string, unknown>[];
  open_items_ack: string[];
  decision: 'accept' | 'hold';
  comment: string | null;
  created_at: string;
}

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      const j = (await res.json()) as { error?: string };
      if (j.error) msg = j.error;
    } catch {
      /* not JSON */
    }
    throw new Error(msg);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  listNotes: (params: Record<string, string | undefined>) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) qs.set(k, v);
    return req<NoteSummary[]>('GET', `/api/notes?${qs.toString()}`);
  },
  getNote: (id: string) => req<Note>('GET', `/api/notes/${id}`),
  createNote: (n: NoteInput) => req<Note>('POST', '/api/notes', n),
  updateNote: (id: string, n: Partial<NoteInput>) => req<Note>('PATCH', `/api/notes/${id}`, n),
  deleteNote: (id: string) => req<void>('DELETE', `/api/notes/${id}`),
  newVersion: (id: string) => req<Note>('POST', `/api/notes/${id}/new-version`),
  timerStart: (id: string) => req<Note>('POST', `/api/notes/${id}/timer/start`),
  timerStop: (id: string) => req<Note>('POST', `/api/notes/${id}/timer/stop`),
  addTime: (id: string, minutes: number) => req<Note>('POST', `/api/notes/${id}/time`, { minutes }),
  listTags: () => req<Tag[]>('GET', '/api/tags'),
  createTag: (name: string) => req<Tag>('POST', '/api/tags', { name }),
  handoff: () => req<HandoffSummary>('GET', '/api/handoff'),
  reviews: () => req<HandoffReview[]>('GET', '/api/handoff/reviews'),
  saveReview: (r: Omit<HandoffReview, 'id' | 'reviewer' | 'created_at'>) =>
    req<HandoffReview>('POST', '/api/handoff/reviews', r),
};

export function formatMinutes(m: number) {
  const total = Math.round(m);
  if (m <= 0) return '0 min';
  if (total < 1) return '< 1 min';
  const h = Math.floor(total / 60);
  const min = total % 60;
  return h ? `${h} h${min ? ` ${min} min` : ''}` : `${min} min`;
}

export function timeAgo(iso: string | null) {
  if (!iso) return '';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}

export function dueLabel(iso: string | null) {
  if (!iso) return '';
  const diff = (new Date(iso).getTime() - Date.now()) / 60000;
  if (diff < 0) return `overdue ${formatMinutes(-diff)}`;
  return `due in ${formatMinutes(diff)}`;
}

export const PRIORITY_COLOR: Record<Priority, string> = {
  critical: '#FF3621',
  high: '#E8892B',
  normal: '#8A9499',
  low: '#C9CED1',
};

/** Show who edited without exposing a full email address on screen. */
export function shortUser(user: string | null | undefined) {
  if (!user) return '';
  if (user === 'seed') return 'seed data';
  const local = user.split('@')[0];
  return local.length > 4 ? `${local.slice(0, 4)}…` : local;
}
