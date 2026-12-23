// Notes: list, markdown editor with live preview, tags, links, versions, timer,
// and the assistant panel. Original code, Apache-2.0.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Button, Input } from '@databricks/appkit-ui/react';
import {
  CheckCircle2,
  Clock,
  CopyPlus,
  Link2,
  Loader2,
  PanelRightClose,
  PanelRightOpen,
  Play,
  Plus,
  Save,
  Search,
  Square,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import {
  api,
  dueLabel,
  formatMinutes,
  PRIORITY_COLOR,
  shortUser,
  timeAgo,
  type Note,
  type NoteInput,
  type NoteSummary,
  type NoteType,
  type Priority,
  type Status,
  type Tag,
} from '../lib/api';
import { Markdown } from '../components/Markdown';
import { TagChip, TagEditor } from '../components/TagEditor';
import { Assistant } from '../components/Assistant';

type Draft = NoteInput & { id?: string };
type ViewMode = 'write' | 'split' | 'preview';

const EMPTY: Draft = { title: '', body_md: '', note_type: 'general', status: null, doc_key: null, priority: 'normal', due_at: null, tags: [] };

const toDraft = (n: Note): Draft => ({
  id: n.id,
  title: n.title,
  body_md: n.body_md,
  note_type: n.note_type,
  status: n.status,
  doc_key: n.doc_key,
  priority: n.priority,
  due_at: n.due_at,
  tags: n.tags.map((t) => t.name),
});

const toLocalInput = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = new Date(iso);
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 16);
};

const sel = 'h-8 rounded-md border border-[#EEEDE9] bg-white px-2 text-xs';

function TypeBadge({ type }: { type: NoteType }) {
  const map: Record<NoteType, string> = {
    instruction: 'bg-[#0B2026] text-white',
    log: 'bg-[#FF3621]/10 text-[#B02A17]',
    evidence: 'bg-[#1B7F5C]/10 text-[#1B7F5C]',
    general: 'bg-[#EEEDE9] text-[#0B2026]',
  };
  return <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${map[type]}`}>{type}</span>;
}

function useTicker(active: boolean) {
  const [, setT] = useState(0);
  useEffect(() => {
    if (!active) return;
    const i = setInterval(() => setT((x) => x + 1), 1000);
    return () => clearInterval(i);
  }, [active]);
}

export function NotesPage() {
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('note');
  const [notes, setNotes] = useState<NoteSummary[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [listError, setListError] = useState<string | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<{ type?: string; tag?: string; priority?: string; status?: string; current?: string }>({});
  const [note, setNote] = useState<Note | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [mode, setMode] = useState<ViewMode>('split');
  const [assistantOpen, setAssistantOpen] = useState(true);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [q, setQ] = useState('');

  const loadList = useCallback(async () => {
    try {
      setListError(null);
      const [n, t] = await Promise.all([api.listNotes({ q, ...filters }), api.listTags()]);
      setNotes(n);
      setTags(t);
    } catch (e) {
      setListError((e as Error).message);
    } finally {
      setLoadingList(false);
    }
  }, [q, filters]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  // Poll while the seed notes are still being indexed on first start.
  useEffect(() => {
    if (!notes.some((n) => n.index_status === 'pending')) return;
    const i = setTimeout(() => void loadList(), 4000);
    return () => clearTimeout(i);
  }, [notes, loadList]);

  const openNote = useCallback(
    (id: string | null) => {
      if (dirty && !window.confirm('Discard unsaved changes?')) return;
      setParams(id ? { note: id } : {});
    },
    [dirty, setParams]
  );

  useEffect(() => {
    setSaveError(null);
    if (!selectedId) {
      setNote(null);
      setDraft(EMPTY);
      setDirty(false);
      return;
    }
    let cancelled = false;
    api
      .getNote(selectedId)
      .then((n) => {
        if (cancelled) return;
        setNote(n);
        setDraft(toDraft(n));
        setDirty(false);
      })
      .catch((e: Error) => !cancelled && setSaveError(e.message));
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const update = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setDraft((d) => ({ ...d, [k]: v }));
    setDirty(true);
  };

  const save = useCallback(async () => {
    if (!draft.title.trim()) {
      setSaveError('Give the note a title first.');
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const body: NoteInput = {
        title: draft.title,
        body_md: draft.body_md,
        note_type: draft.note_type,
        status: draft.note_type === 'log' ? (draft.status ?? 'open') : null,
        doc_key: draft.note_type === 'instruction' ? draft.doc_key || null : null,
        priority: draft.priority,
        due_at: draft.due_at || null,
        tags: draft.tags,
      };
      const saved = draft.id ? await api.updateNote(draft.id, body) : await api.createNote(body);
      setNote(saved);
      setDraft(toDraft(saved));
      setDirty(false);
      if (!draft.id) setParams({ note: saved.id });
      void loadList();
    } catch (e) {
      setSaveError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }, [draft, loadList, setParams]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [save]);

  const act = async (fn: () => Promise<Note>) => {
    try {
      const n = await fn();
      setNote(n);
      if (!dirty) setDraft(toDraft(n));
      void loadList();
    } catch (e) {
      setSaveError((e as Error).message);
    }
  };

  const remove = async () => {
    if (!note || !window.confirm(`Delete “${note.title}”? This cannot be undone.`)) return;
    await api.deleteNote(note.id);
    setDirty(false);
    setParams({});
    void loadList();
  };

  const newVersion = async () => {
    if (!note) return;
    if (dirty && !window.confirm('Create the new version from the last saved text?')) return;
    const n = await api.newVersion(note.id);
    setDirty(false);
    setParams({ note: n.id });
    void loadList();
  };

  const titleIndex = useMemo(() => {
    const m = new Map<string, NoteSummary>();
    for (const n of [...notes].sort((a, b) => a.version - b.version)) m.set(n.title.toLowerCase(), n);
    return m;
  }, [notes]);

  const onWikiLink = async (title: string) => {
    const hit = titleIndex.get(title.toLowerCase());
    if (hit) return openNote(hit.id);
    if (window.confirm(`No note called “${title}”. Create it?`)) {
      const n = await api.createNote({ ...EMPTY, title, body_md: `# ${title}\n\n`, tags: [] });
      setParams({ note: n.id });
      void loadList();
    }
  };

  const running = note?.running_timers?.[0];
  useTicker(Boolean(running));
  const runningMinutes = running ? (Date.now() - new Date(running.started_at).getTime()) / 60000 : 0;

  const onSearch = (v: string) => {
    setSearch(v);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => setQ(v), 250);
  };

  const toggle = (k: keyof typeof filters, v: string | undefined) => setFilters((f) => ({ ...f, [k]: f[k] === v ? undefined : v }));
  const superseded = note && note.doc_key && note.latest_version != null && note.version < note.latest_version;

  return (
    <div className="flex h-full min-h-0">
      {/* List */}
      <aside className="flex w-[300px] shrink-0 flex-col border-r border-[#EEEDE9] bg-[#F9F7F4]">
        <div className="space-y-2 p-3">
          <div className="relative">
            <Search className="absolute left-2 top-2.5 h-3.5 w-3.5 text-muted-foreground" aria-hidden />
            <Input aria-label="Search notes" value={search} onChange={(e) => onSearch(e.target.value)} placeholder="Search notes" className="h-8 bg-white pl-7 text-xs" />
          </div>
          <div className="flex flex-wrap gap-1">
            {(['instruction', 'log', 'evidence', 'general'] as NoteType[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => toggle('type', t)}
                className={`rounded-full border px-2 py-0.5 text-[11px] capitalize ${filters.type === t ? 'border-[#0B2026] bg-[#0B2026] text-white' : 'border-[#EEEDE9] bg-white'}`}
              >
                {t}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <select aria-label="Filter by priority" className={sel} value={filters.priority ?? ''} onChange={(e) => setFilters((f) => ({ ...f, priority: e.target.value || undefined }))}>
              <option value="">Any priority</option>
              {(['critical', 'high', 'normal', 'low'] as Priority[]).map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-1 text-[11px]">
              <input type="checkbox" checked={filters.status === 'open'} onChange={() => toggle('status', 'open')} /> open
            </label>
            <label className="flex items-center gap-1 text-[11px]">
              <input type="checkbox" checked={filters.current === 'true'} onChange={() => toggle('current', 'true')} /> current only
            </label>
          </div>
          {tags.length ? (
            <div className="flex max-h-20 flex-wrap gap-1 overflow-y-auto">
              {tags.map((t) => (
                <span key={t.id} className={filters.tag === t.name ? 'rounded-full ring-2 ring-[#FF3621]' : ''}>
                  <TagChip tag={t} onClick={() => toggle('tag', t.name)} />
                </span>
              ))}
            </div>
          ) : null}
          <Button size="sm" className="h-8 w-full gap-1 bg-[#FF3621] text-xs hover:bg-[#e22e1a]" onClick={() => openNote(null)}>
            <Plus className="h-3.5 w-3.5" /> New note
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {loadingList ? <p className="p-3 text-xs text-muted-foreground">Loading notes…</p> : null}
          {listError ? <p className="m-2 rounded bg-red-50 p-2 text-xs text-red-700">Could not load notes: {listError}</p> : null}
          {!loadingList && !listError && notes.length === 0 ? <p className="p-3 text-xs text-muted-foreground">No notes match.</p> : null}
          <ul className="space-y-1">
            {notes.map((n) => {
              const sup = n.doc_key && n.latest_version != null && n.version < n.latest_version;
              return (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => openNote(n.id)}
                    className={`w-full rounded-md px-2.5 py-2 text-left transition-colors ${selectedId === n.id ? 'bg-white shadow-sm ring-1 ring-[#EEEDE9]' : 'hover:bg-white/70'} ${sup ? 'opacity-60' : ''}`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: PRIORITY_COLOR[n.priority] }} title={`${n.priority} priority`} />
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-[#0B2026]">{n.title}</span>
                      {n.index_status !== 'indexed' ? (
                        <span title={n.index_status === 'failed' ? 'Indexing failed' : 'Indexing…'}>
                          {n.index_status === 'failed' ? <TriangleAlert className="h-3 w-3 text-red-600" /> : <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      <TypeBadge type={n.note_type} />
                      {n.doc_key ? <span className={`rounded border px-1 text-[10px] ${sup ? 'line-through' : ''}`}>v{n.version}</span> : null}
                      {sup ? <span className="text-[10px] text-[#FF3621]">superseded</span> : null}
                      {n.status ? <span className={`text-[10px] font-semibold ${n.status === 'open' ? 'text-[#B02A17]' : 'text-[#1B7F5C]'}`}>{n.status}</span> : null}
                      {n.due_at && n.status !== 'resolved' ? <span className="text-[10px] text-muted-foreground">{dueLabel(n.due_at)}</span> : null}
                      {n.minutes_tracked > 0 ? (
                        <span className="flex items-center gap-0.5 text-[10px] text-muted-foreground">
                          <Clock className="h-2.5 w-2.5" />
                          {formatMinutes(n.minutes_tracked)}
                        </span>
                      ) : null}
                    </div>
                    {n.excerpt ? <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">{n.excerpt.replace(/[#*|`>-]/g, ' ')}</p> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </aside>

      {/* Editor */}
      <section className="flex min-w-0 flex-1 flex-col bg-white">
        <div className="flex flex-wrap items-center gap-2 border-b border-[#EEEDE9] px-5 py-3">
          <input
            aria-label="Note title"
            value={draft.title}
            onChange={(e) => update('title', e.target.value)}
            placeholder="Note title"
            className="min-w-[240px] flex-1 bg-transparent text-xl font-semibold text-[#0B2026] outline-none placeholder:text-[#C9CED1]"
          />
          {dirty ? <span className="h-2 w-2 rounded-full bg-[#FF3621]" title="Unsaved changes" /> : null}
          <div className="flex rounded-md border border-[#EEEDE9] p-0.5 text-xs">
            {(['write', 'split', 'preview'] as ViewMode[]).map((m) => (
              <button key={m} type="button" onClick={() => setMode(m)} className={`rounded px-2 py-1 capitalize ${mode === m ? 'bg-[#0B2026] text-white' : ''}`}>
                {m}
              </button>
            ))}
          </div>
          <Button size="sm" onClick={() => void save()} disabled={saving} className="h-8 gap-1 bg-[#0B2026] text-xs">
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            {saving ? 'Saving & indexing…' : 'Save'}
          </Button>
          {note ? (
            <Button size="sm" variant="ghost" onClick={() => void remove()} aria-label="Delete note" className="h-8 px-2 text-muted-foreground hover:text-red-600">
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" onClick={() => setAssistantOpen((o) => !o)} aria-label="Toggle assistant" className="h-8 px-2">
            {assistantOpen ? <PanelRightClose className="h-4 w-4" /> : <PanelRightOpen className="h-4 w-4" />}
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-[#EEEDE9] bg-[#F9F7F4]/60 px-5 py-2 text-xs">
          <select aria-label="Note type" className={sel} value={draft.note_type} onChange={(e) => update('note_type', e.target.value as NoteType)}>
            <option value="general">General</option>
            <option value="instruction">Instruction</option>
            <option value="log">Shift log</option>
            <option value="evidence">Evidence</option>
          </select>
          {draft.note_type === 'log' ? (
            <select aria-label="Status" className={sel} value={draft.status ?? 'open'} onChange={(e) => update('status', e.target.value as Status)}>
              <option value="open">Open</option>
              <option value="resolved">Resolved</option>
            </select>
          ) : null}
          <select aria-label="Priority" className={sel} value={draft.priority} onChange={(e) => update('priority', e.target.value as Priority)}>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="normal">Normal</option>
            <option value="low">Low</option>
          </select>
          <label className="flex items-center gap-1">
            Due
            <input
              type="datetime-local"
              aria-label="Due"
              className={sel}
              value={toLocalInput(draft.due_at)}
              onChange={(e) => update('due_at', e.target.value ? new Date(e.target.value).toISOString() : null)}
            />
          </label>
          {draft.note_type === 'instruction' ? (
            <label className="flex items-center gap-1">
              Doc key
              <input aria-label="Doc key" className={`${sel} w-40`} value={draft.doc_key ?? ''} onChange={(e) => update('doc_key', e.target.value)} placeholder="e.g. line3-case-sealer" />
              {note?.doc_key ? <span className="rounded border px-1.5 py-0.5 font-semibold">v{note.version}</span> : null}
            </label>
          ) : null}
          <div className="ml-auto flex items-center gap-1.5">
            {note ? (
              <>
                <Clock className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                <span className="tabular-nums">{formatMinutes(note.minutes_tracked)}</span>
                {running ? (
                  <Button size="sm" variant="outline" className="h-7 gap-1 border-[#FF3621] px-2 text-[11px] text-[#FF3621]" onClick={() => void act(() => api.timerStop(note.id))}>
                    <Square className="h-3 w-3" /> Stop {String(Math.floor(runningMinutes)).padStart(2, '0')}:{String(Math.floor((runningMinutes * 60) % 60)).padStart(2, '0')}
                  </Button>
                ) : (
                  <Button size="sm" variant="outline" className="h-7 gap-1 px-2 text-[11px]" onClick={() => void act(() => api.timerStart(note.id))}>
                    <Play className="h-3 w-3" /> Start timer
                  </Button>
                )}
                <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px]" onClick={() => void act(() => api.addTime(note.id, 15))}>
                  +15 min
                </Button>
              </>
            ) : null}
          </div>
        </div>

        <div className="border-b border-[#EEEDE9] px-5 py-2">
          <TagEditor value={draft.tags} allTags={tags} onChange={(t) => update('tags', t)} />
        </div>

        {superseded ? (
          <div className="flex items-center gap-2 bg-[#FF3621]/10 px-5 py-1.5 text-xs text-[#B02A17]">
            <TriangleAlert className="h-3.5 w-3.5" /> This is v{note!.version}. v{note!.latest_version} is current; the assistant will not use this version.
          </div>
        ) : null}

        <div className={`grid min-h-0 flex-1 ${mode === 'split' ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {mode !== 'preview' ? (
            <textarea
              aria-label="Markdown"
              value={draft.body_md}
              onChange={(e) => update('body_md', e.target.value)}
              placeholder={'Write in markdown. Link notes with [[Note title]].\n\n# Heading\n- list item\n| table | header |'}
              className="h-full min-h-0 resize-none border-r border-[#EEEDE9] p-5 font-mono text-[13px] leading-6 outline-none"
              spellCheck
            />
          ) : null}
          {mode !== 'write' ? (
            <div className="min-h-0 overflow-y-auto p-5">
              {draft.body_md.trim() ? (
                <Markdown className="text-sm" onWikiLink={(t) => void onWikiLink(t)}>
                  {draft.body_md}
                </Markdown>
              ) : (
                <p className="text-sm text-muted-foreground">The rendered preview appears here.</p>
              )}
            </div>
          ) : null}
        </div>

        <footer className="grid grid-cols-1 gap-4 border-t border-[#EEEDE9] bg-[#F9F7F4]/60 px-5 py-3 text-xs md:grid-cols-3">
          <div>
            {saveError ? (
              <p className="rounded bg-red-50 px-2 py-1 text-red-700">
                {saveError}{' '}
                <button type="button" className="underline" onClick={() => void save()}>
                  Retry
                </button>
              </p>
            ) : note ? (
              note.index_status === 'indexed' ? (
                <p className="flex items-center gap-1 text-[#1B7F5C]">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Indexed for the assistant {timeAgo(note.indexed_at)}
                </p>
              ) : note.index_status === 'failed' ? (
                <p className="text-red-700">
                  Indexing failed: {note.index_error}{' '}
                  <button type="button" className="underline" onClick={() => void save()}>
                    Retry
                  </button>
                </p>
              ) : (
                <p className="text-muted-foreground">Indexing…</p>
              )
            ) : (
              <p className="text-muted-foreground">New note. Saving embeds it for the assistant right away.</p>
            )}
            {note ? <p className="mt-1 text-muted-foreground">Updated {timeAgo(note.updated_at)} by {shortUser(note.updated_by)}</p> : null}
          </div>
          <div>
            <p className="mb-1 flex items-center gap-1 font-semibold text-[#0B2026]">
              <Link2 className="h-3.5 w-3.5" /> Links
            </p>
            {note && (note.links.length || note.backlinks.length || note.unresolved_links.length) ? (
              <ul className="space-y-0.5">
                {note.links.map((l) => (
                  <li key={`o-${l.kind}-${l.id}`}>
                    → <button type="button" className="hover:underline" onClick={() => openNote(l.id)}>{l.title}</button>
                    {l.kind === 'supersedes' ? <span className="text-muted-foreground"> (supersedes v{l.version})</span> : null}
                  </li>
                ))}
                {note.backlinks.map((l) => (
                  <li key={`b-${l.kind}-${l.id}`}>
                    ← <button type="button" className="hover:underline" onClick={() => openNote(l.id)}>{l.title}</button>
                    {l.kind === 'supersedes' ? <span className="text-muted-foreground"> (superseded by v{l.version})</span> : null}
                  </li>
                ))}
                {note.unresolved_links.map((t) => (
                  <li key={`u-${t}`} className="text-muted-foreground">
                    ? <button type="button" className="border-b border-dashed hover:text-[#0B2026]" onClick={() => void onWikiLink(t)}>{t}</button> (no note yet)
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">Link notes with [[Note title]].</p>
            )}
          </div>
          <div>
            {note?.doc_key ? (
              <>
                <div className="mb-1 flex items-center gap-2">
                  <p className="font-semibold text-[#0B2026]">Versions</p>
                  <Button size="sm" variant="outline" className="h-6 gap-1 px-2 text-[11px]" onClick={() => void newVersion()}>
                    <CopyPlus className="h-3 w-3" /> New version
                  </Button>
                </div>
                <ul className="space-y-0.5">
                  {note.versions.map((v) => (
                    <li key={v.id}>
                      <button type="button" className={`hover:underline ${v.id === note.id ? 'font-semibold' : ''}`} onClick={() => openNote(v.id)}>
                        v{v.version}
                      </button>{' '}
                      <span className="text-muted-foreground">· {v.effective_from ? new Date(v.effective_from).toLocaleDateString() : 'no date'}</span>
                      {v.version === note.latest_version ? <span className="ml-1 rounded bg-[#1B7F5C]/10 px-1 text-[#1B7F5C]">current</span> : null}
                    </li>
                  ))}
                </ul>
              </>
            ) : note?.note_type === 'instruction' ? (
              <Button size="sm" variant="outline" className="h-6 gap-1 px-2 text-[11px]" onClick={() => void newVersion()}>
                <CopyPlus className="h-3 w-3" /> Start versioning
              </Button>
            ) : null}
          </div>
        </footer>
      </section>

      {assistantOpen ? (
        <aside className="w-[400px] shrink-0 border-l border-[#EEEDE9] bg-[#F9F7F4]">
          <Assistant onOpenNote={(id) => openNote(id)} />
        </aside>
      ) : null}
    </div>
  );
}
