// Handoff review: current instructions, open items, assistant, sign-off saved
// to Lakebase. Original code, Apache-2.0.
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button, Textarea } from '@databricks/appkit-ui/react';
import { ClipboardCheck, Loader2 } from 'lucide-react';
import { api, dueLabel, PRIORITY_COLOR, shortUser, timeAgo, type HandoffReview, type HandoffSummary, type RagSource } from '../lib/api';
import { Assistant } from '../components/Assistant';

export function HandoffPage() {
  const nav = useNavigate();
  const [data, setData] = useState<HandoffSummary | null>(null);
  const [reviews, setReviews] = useState<HandoffReview[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [ack, setAck] = useState<Set<string>>(new Set());
  const [decision, setDecision] = useState<'accept' | 'hold'>('hold');
  const [comment, setComment] = useState('');
  const [turn, setTurn] = useState<{ question: string; answer: string; sources: RagSource[] } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const [d, r] = await Promise.all([api.handoff(), api.reviews()]);
      setData(d);
      setReviews(r);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const open = data?.open_items ?? [];
  const allAck = open.every((o) => ack.has(o.id));

  const submit = async () => {
    setSaving(true);
    setSaved(null);
    try {
      await api.saveReview({
        question: turn?.question ?? null,
        answer: turn?.answer ?? null,
        cited: (turn?.sources ?? []).filter((s) => s.ref).map((s) => ({ ref: s.ref, note_id: s.note_id, title: s.title, version: s.version })),
        open_items_ack: [...ack],
        decision,
        comment: comment || null,
      });
      setSaved(decision === 'accept' ? 'Handoff accepted and saved.' : 'Handoff put on hold and saved.');
      setComment('');
      void load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const openNote = (id: string) => nav(`/?note=${id}`);

  return (
    <div className="flex h-full min-h-0">
      <div className="min-w-0 flex-1 overflow-y-auto bg-[#F9F7F4] p-6">
        <div className="mx-auto max-w-5xl space-y-6">
          <div>
            <h1 className="text-xl font-semibold text-[#0B2026]">Handoff review</h1>
            <p className="text-sm text-muted-foreground">Which instruction applies now, and what is still open? Acknowledge each open item before you accept the shift.</p>
          </div>
          {error ? <p className="rounded bg-red-50 p-2 text-sm text-red-700">{error}</p> : null}
          {!data && !error ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading…
            </p>
          ) : null}
          {data ? (
            <div className="grid gap-5 lg:grid-cols-3">
              <section className="rounded-lg border border-[#EEEDE9] bg-white p-4 lg:col-span-1">
                <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Open items ({open.length})</h2>
                {open.length === 0 ? <p className="text-sm text-muted-foreground">Nothing open.</p> : null}
                <ul className="space-y-2">
                  {open.map((o) => (
                    <li key={o.id} className="rounded-md border border-[#EEEDE9] p-2.5">
                      <label className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          className="mt-1"
                          checked={ack.has(o.id)}
                          onChange={(e) =>
                            setAck((s) => {
                              const n = new Set(s);
                              if (e.target.checked) n.add(o.id);
                              else n.delete(o.id);
                              return n;
                            })
                          }
                          aria-label={`Acknowledge ${o.title}`}
                        />
                        <span className="min-w-0">
                          <span className="flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full" style={{ background: PRIORITY_COLOR[o.priority] }} />
                            <button type="button" className="text-left text-sm font-medium text-[#0B2026] hover:underline" onClick={() => openNote(o.id)}>
                              {o.title}
                            </button>
                          </span>
                          <span className="block text-[11px] text-muted-foreground">
                            {o.priority}
                            {o.due_at ? ` · ${dueLabel(o.due_at)}` : ''}
                          </span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </section>
              <section className="rounded-lg border border-[#EEEDE9] bg-white p-4">
                <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Current instructions</h2>
                <ul className="space-y-1.5">
                  {data.current_instructions.map((n) => (
                    <li key={n.id} className="flex items-center gap-2 text-sm">
                      <button type="button" className="min-w-0 flex-1 truncate text-left hover:underline" onClick={() => openNote(n.id)}>
                        {n.title}
                      </button>
                      {n.doc_key ? <span className="rounded bg-[#1B7F5C]/10 px-1.5 text-[11px] text-[#1B7F5C]">v{n.version} current</span> : null}
                    </li>
                  ))}
                </ul>
              </section>
              <section className="rounded-lg border border-[#EEEDE9] bg-white p-4">
                <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Resolved in the last 24 h</h2>
                {data.resolved_recently.length === 0 ? <p className="text-sm text-muted-foreground">None.</p> : null}
                <ul className="space-y-1.5">
                  {data.resolved_recently.map((n) => (
                    <li key={n.id} className="text-sm">
                      <button type="button" className="hover:underline" onClick={() => openNote(n.id)}>
                        {n.title}
                      </button>{' '}
                      <span className="text-[11px] text-muted-foreground">{timeAgo(n.updated_at)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          ) : null}

          <section className="rounded-lg border border-[#EEEDE9] bg-white p-4">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-[#0B2026]">
              <ClipboardCheck className="h-4 w-4 text-[#FF3621]" /> Sign off this handoff
            </h2>
            {turn ? (
              <p className="mb-2 text-xs text-muted-foreground">
                Attaching the last assistant answer to “{turn.question.slice(0, 80)}” with {turn.sources.filter((s) => s.ref).length} cited sources.
              </p>
            ) : (
              <p className="mb-2 text-xs text-muted-foreground">Tip: ask the assistant first; its last answer and sources are saved with the review.</p>
            )}
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <label className={`flex items-center gap-1.5 ${allAck ? '' : 'opacity-50'}`}>
                <input type="radio" name="decision" checked={decision === 'accept'} disabled={!allAck} onChange={() => setDecision('accept')} /> Accept the shift
              </label>
              <label className="flex items-center gap-1.5">
                <input type="radio" name="decision" checked={decision === 'hold'} onChange={() => setDecision('hold')} /> Hold (needs follow-up)
              </label>
              {!allAck ? <span className="text-xs text-[#B02A17]">Acknowledge all {open.length} open items to accept.</span> : null}
            </div>
            <Textarea aria-label="Comment" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Comment for the record (optional)" className="mt-3 text-sm" rows={2} />
            <div className="mt-3 flex items-center gap-3">
              <Button onClick={() => void submit()} disabled={saving || (decision === 'accept' && !allAck)} className="bg-[#0B2026]">
                {saving ? 'Saving…' : 'Save review'}
              </Button>
              {saved ? <span className="text-sm text-[#1B7F5C]">{saved}</span> : null}
            </div>
          </section>

          <section>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Past reviews</h2>
            {reviews.length === 0 ? <p className="text-sm text-muted-foreground">No reviews yet.</p> : null}
            <ul className="space-y-2">
              {reviews.map((r) => (
                <li key={r.id} className="rounded-md border border-[#EEEDE9] bg-white p-3 text-sm">
                  <div className="flex items-center gap-2">
                    <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${r.decision === 'accept' ? 'bg-[#1B7F5C]/10 text-[#1B7F5C]' : 'bg-[#FF3621]/10 text-[#B02A17]'}`}>
                      {r.decision}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {new Date(r.created_at).toLocaleString()} · {shortUser(r.reviewer)} · {r.open_items_ack.length} open items acknowledged · {r.cited.length} sources
                    </span>
                  </div>
                  {r.question ? <p className="mt-1 text-xs"><span className="font-medium">Q:</span> {r.question}</p> : null}
                  {r.comment ? <p className="mt-1 text-xs text-muted-foreground">{r.comment}</p> : null}
                </li>
              ))}
            </ul>
          </section>
          <p className="text-xs text-muted-foreground">
            Notes live in <Link to="/" className="underline">Notes</Link>. Data is synthetic.
          </p>
        </div>
      </div>
      <aside className="w-[420px] shrink-0 border-l border-[#EEEDE9] bg-[#F9F7F4]">
        <Assistant title="Ask about this handoff" onOpenNote={openNote} onTurn={setTurn} />
      </aside>
    </div>
  );
}
