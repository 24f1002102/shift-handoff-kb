// Tag chips with autocomplete; Enter creates a new tag. Original code, Apache-2.0.
import { useState } from 'react';
import { X } from 'lucide-react';
import type { Tag } from '../lib/api';

export function TagChip({ tag, onRemove, onClick }: { tag: Pick<Tag, 'name' | 'color'>; onRemove?: () => void; onClick?: () => void }) {
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
      style={{ borderColor: `${tag.color}55`, color: tag.color, background: `${tag.color}10` }}
    >
      {onClick ? (
        <button type="button" onClick={onClick} className="hover:underline">
          #{tag.name}
        </button>
      ) : (
        <span>#{tag.name}</span>
      )}
      {onRemove ? (
        <button type="button" onClick={onRemove} aria-label={`Remove tag ${tag.name}`} className="opacity-70 hover:opacity-100">
          <X className="h-3 w-3" />
        </button>
      ) : null}
    </span>
  );
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, '-');

export function TagEditor({ value, allTags, onChange }: { value: string[]; allTags: Tag[]; onChange: (tags: string[]) => void }) {
  const [text, setText] = useState('');
  const q = norm(text);
  const suggestions = q ? allTags.filter((t) => t.name.includes(q) && !value.includes(t.name)).slice(0, 6) : [];
  const add = (name: string) => {
    const n = norm(name);
    if (n && !value.includes(n)) onChange([...value, n]);
    setText('');
  };
  const colorOf = (name: string) => allTags.find((t) => t.name === name)?.color ?? '#0B2026';
  return (
    <div className="relative">
      <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-md border border-[#EEEDE9] bg-white px-2 py-1.5">
        {value.map((name) => (
          <TagChip key={name} tag={{ name, color: colorOf(name) }} onRemove={() => onChange(value.filter((v) => v !== name))} />
        ))}
        <input
          aria-label="Add tag"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              add(text);
            } else if (e.key === 'Backspace' && !text && value.length) {
              onChange(value.slice(0, -1));
            }
          }}
          placeholder={value.length ? 'Add tag…' : 'Add tags (Enter to create)…'}
          className="min-w-[120px] flex-1 bg-transparent text-xs outline-none"
        />
      </div>
      {suggestions.length || (q && !allTags.some((t) => t.name === q)) ? (
        <div className="absolute z-20 mt-1 w-64 rounded-md border border-[#EEEDE9] bg-white p-1 shadow-lg">
          {suggestions.map((t) => (
            <button key={t.id} type="button" onClick={() => add(t.name)} className="block w-full rounded px-2 py-1 text-left text-xs hover:bg-[#F9F7F4]">
              #{t.name} <span className="text-muted-foreground">({t.note_count ?? 0})</span>
            </button>
          ))}
          {q && !allTags.some((t) => t.name === q) ? (
            <button type="button" onClick={() => add(q)} className="block w-full rounded px-2 py-1 text-left text-xs text-[#FF3621] hover:bg-[#F9F7F4]">
              Create tag “#{q}”
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
