// RAG assistant panel. Chat transport and persistence are MODIFIED from
// databricks/app-templates rag-chat ChatPage.tsx (DB license, see LICENSE-DATABRICKS);
// cited sources, superseded versions and note navigation added in Dec 2026.
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, type UIMessage } from 'ai';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Textarea } from '@databricks/appkit-ui/react';
import { FileText, MessageSquarePlus, Sparkles } from 'lucide-react';
import { Markdown } from './Markdown';
import type { RagSource } from '../lib/api';

const MAX_HISTORY_MESSAGES = 20;

function createTransport(chatIdRef: React.RefObject<string | null>) {
  return new DefaultChatTransport({
    api: '/api/chat',
    body: () => (chatIdRef.current ? { chatId: chatIdRef.current } : {}),
    headers: { 'Content-Type': 'application/json' },
    prepareSendMessagesRequest: ({ messages, body }) => ({
      body: {
        ...body,
        messages: messages.slice(-MAX_HISTORY_MESSAGES).map((m) => ({
          ...m,
          parts: m.parts.filter((p) => p.type === 'text'),
        })),
      },
    }),
  });
}

export function extractSources(message: { parts?: unknown[] }): RagSource[] {
  return (message.parts ?? [])
    .filter((p): p is { type: string; data: RagSource[] } => {
      if (typeof p !== 'object' || p === null) return false;
      return (p as { type?: unknown }).type === 'data-sources';
    })
    .flatMap((p) => p.data);
}

export function messageText(m: UIMessage) {
  return m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('');
}

function Sources({
  sources,
  highlight,
  onOpenNote,
  messageId,
}: {
  sources: RagSource[];
  highlight: string | null;
  onOpenNote?: (id: string) => void;
  messageId: string;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const used = sources.filter((s) => s.ref);
  const superseded = sources.filter((s) => !s.ref);
  if (!sources.length) return null;
  const row = (s: RagSource) => {
    const key = s.chunk_id;
    const hi = highlight === `${messageId}:${s.ref}` && s.ref;
    return (
      <li
        key={key}
        id={s.ref ? `src-${messageId}-${s.ref}` : undefined}
        className={`rounded-md border px-2.5 py-2 transition-colors ${hi ? 'border-[#FF3621] bg-[#FF3621]/5' : 'border-[#EEEDE9] bg-white'} ${
          s.superseded ? 'opacity-60' : ''
        }`}
      >
        <div className="flex items-center gap-2 text-xs">
          {s.ref ? (
            <span className="rounded bg-[#0B2026] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">{s.ref}</span>
          ) : null}
          <button
            type="button"
            className="min-w-0 flex-1 truncate text-left font-medium text-[#0B2026] hover:underline"
            onClick={() => onOpenNote?.(s.note_id)}
            title="Open note"
          >
            {s.title}
          </button>
          {s.doc_key ? (
            <span className={`rounded border px-1 text-[10px] ${s.superseded ? 'line-through' : ''}`}>v{s.version}</span>
          ) : null}
          {s.reason === 'open-item' ? (
            <span className="rounded bg-[#FF3621]/10 px-1 text-[10px] font-semibold text-[#B02A17]" title="Added because it is an open shift log">
              open item
            </span>
          ) : (
            <span className="text-[10px] text-muted-foreground">{Math.round(s.similarity * 100)}%</span>
          )}
        </div>
        <div className="mt-1 flex items-center gap-1 text-[10px] uppercase tracking-wide text-muted-foreground">
          <span>{s.note_type}</span>
          {s.status ? <span>· {s.status}</span> : null}
          {s.superseded ? <span className="text-[#FF3621]">· superseded by v{s.latest_version}</span> : null}
          <button type="button" className="ml-auto normal-case underline" onClick={() => setOpen(open === key ? null : key)}>
            {open === key ? 'hide text' : 'show text'}
          </button>
        </div>
        {open === key ? (
          <pre className="mt-1.5 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-[#F9F7F4] p-2 font-sans text-xs">{s.content}</pre>
        ) : null}
      </li>
    );
  };
  return (
    <div className="mt-2 space-y-2">
      {used.length ? (
        <div>
          <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Sources used</p>
          <ul className="space-y-1.5">{used.map(row)}</ul>
        </div>
      ) : null}
      {superseded.length ? (
        <div>
          <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            Superseded versions (not used)
          </p>
          <ul className="space-y-1.5">{superseded.map(row)}</ul>
        </div>
      ) : null}
    </div>
  );
}

const SUGGESTIONS = [
  'What is the current case-seal glue temperature on Line 3?',
  'What is still open for the next shift?',
  'What happened with the flaps on Line 3, and which pallets are held?',
];

interface AssistantProps {
  onOpenNote?: (id: string) => void;
  onTurn?: (turn: { question: string; answer: string; sources: RagSource[] }) => void;
  compact?: boolean;
  title?: string;
}

export function Assistant({ onOpenNote, onTurn, compact, title = 'Assistant' }: AssistantProps) {
  const chatIdRef = useRef<string | null>(null);
  const transportRef = useRef(createTransport(chatIdRef));
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { messages, setMessages, sendMessage, status } = useChat({
    transport: transportRef.current,
    onError: (e) => setError(e.message || 'The assistant is unavailable.'),
  });

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  // Report each finished turn (question, answer, sources) to the parent.
  const reported = useRef<string | null>(null);
  useEffect(() => {
    if (status !== 'ready' || !onTurn) return;
    const last = messages[messages.length - 1];
    const prev = messages[messages.length - 2];
    if (!last || last.role !== 'assistant' || !prev || reported.current === last.id) return;
    reported.current = last.id;
    onTurn({ question: messageText(prev), answer: messageText(last), sources: extractSources(last) });
  }, [status, messages, onTurn]);

  const ask = useCallback(
    async (text: string) => {
      const q = text.trim();
      if (!q || status !== 'ready') return;
      setError(null);
      setInput('');
      if (!chatIdRef.current) {
        const res = await fetch('/api/chats', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: q.slice(0, 80) }),
        });
        if (!res.ok) {
          setError('Could not start a chat.');
          return;
        }
        chatIdRef.current = ((await res.json()) as { id: string }).id;
      }
      await sendMessage({ text: q });
    },
    [status, sendMessage]
  );

  const newChat = () => {
    chatIdRef.current = null;
    setMessages([]);
    setError(null);
  };

  const busy = status === 'submitted' || status === 'streaming';

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-[#EEEDE9] px-4 py-3">
        <Sparkles className="h-4 w-4 text-[#FF3621]" aria-hidden />
        <h2 className="text-sm font-semibold text-[#0B2026]">{title}</h2>
        <span className="text-[11px] text-muted-foreground">RAG over your notes · Lakebase pgvector</span>
        <Button variant="ghost" size="sm" className="ml-auto h-7 gap-1 px-2 text-xs" onClick={newChat} aria-label="New chat">
          <MessageSquarePlus className="h-3.5 w-3.5" /> New
        </Button>
      </div>
      <div ref={scrollRef} className={`min-h-0 flex-1 overflow-y-auto px-4 py-3 ${compact ? 'max-h-[460px]' : ''}`}>
        {messages.length === 0 ? (
          <div className="space-y-2 pt-2">
            <p className="text-xs text-muted-foreground">
              Answers come only from the notes, with sources. Older instruction versions are never used.
            </p>
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => void ask(s)}
                className="block w-full rounded-md border border-[#EEEDE9] bg-white px-3 py-2 text-left text-xs text-[#0B2026] hover:border-[#FF3621]"
              >
                {s}
              </button>
            ))}
          </div>
        ) : null}
        <div className="space-y-4">
          {messages.map((m) => (
            <div key={m.id}>
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                {m.role === 'user' ? 'You' : 'Assistant'}
              </p>
              {m.role === 'user' ? (
                <p className="whitespace-pre-wrap rounded-md bg-[#0B2026] px-3 py-2 text-sm text-white">{messageText(m)}</p>
              ) : (
                <>
                  <Markdown
                    className="text-sm"
                    citations
                    onCitation={(ref) => {
                      setHighlight(`${m.id}:${ref}`);
                      document.getElementById(`src-${m.id}-${ref}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    }}
                  >
                    {messageText(m) || (busy ? '…' : '')}
                  </Markdown>
                  <Sources sources={extractSources(m)} highlight={highlight} onOpenNote={onOpenNote} messageId={m.id} />
                </>
              )}
            </div>
          ))}
          {status === 'submitted' ? <p className="text-xs text-muted-foreground">Searching the notes…</p> : null}
          {error ? <p className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
        </div>
      </div>
      <form
        className="flex items-end gap-2 border-t border-[#EEEDE9] p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(input);
        }}
      >
        <Textarea
          aria-label="Ask the assistant"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void ask(input);
            }
          }}
          rows={2}
          placeholder="Ask about the notes… (Shift+Enter for a new line)"
          className="min-h-[44px] resize-none text-sm"
        />
        <Button type="submit" disabled={busy || !input.trim()} className="bg-[#FF3621] hover:bg-[#e22e1a]">
          {busy ? '…' : 'Ask'}
        </Button>
      </form>
      <p className="flex items-center gap-1 px-3 pb-2 text-[10px] text-muted-foreground">
        <FileText className="h-3 w-3" aria-hidden /> Saving a note re-embeds it right away, so the next answer sees the change.
      </p>
    </div>
  );
}
