'use client';

import type { CompanySummary, LookupItem } from '@rnp/shared';
import { normalizeCompanyName } from '@rnp/shared';
import { Plus, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { api } from '@/lib/api-client';
import { errorMessage } from '@/lib/use-api';
import { cn } from '@/lib/utils';

type Option = { kind: 'company'; company: CompanySummary } | { kind: 'create'; name: string };

const DEBOUNCE_MS = 250;

/**
 * Company autocomplete (ARIA combobox). Searches the master list by name or alias with fuzzy
 * matching. With `allowCreate`, a member can add a company that is not listed yet.
 */
export function CompanyPicker({
  id,
  value,
  onChange,
  allowCreate = false,
  placeholder = 'Start typing a company name',
  invalid = false,
  describedBy,
}: {
  id: string;
  value: LookupItem | null;
  onChange: (company: LookupItem | null) => void;
  allowCreate?: boolean;
  placeholder?: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  const listId = useId();
  const [text, setText] = useState('');
  const [results, setResults] = useState<CompanySummary[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const query = text.trim();
    if (query.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      api
        .get<{ items: CompanySummary[] }>(
          '/v1/master/companies',
          { q: query, limit: 8 },
          { auth: false },
        )
        .then((res) => {
          if (!cancelled) {
            setResults(res.items);
            setActive(0);
          }
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        });
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [text]);

  const query = text.trim();
  // Results of an older, longer query are ignored once the text is too short to search.
  const shown = query.length >= 2 ? results : [];
  const exact = shown.some(
    (r) => normalizeCompanyName(r.matchedAlias) === normalizeCompanyName(query),
  );
  const options: Option[] = [
    ...shown.map((company) => ({ kind: 'company' as const, company })),
    ...(allowCreate && query.length >= 2 && !exact
      ? [{ kind: 'create' as const, name: query }]
      : []),
  ];

  async function choose(option: Option) {
    setError(null);
    if (option.kind === 'company') {
      onChange({ id: option.company.id, name: option.company.name });
    } else {
      setBusy(true);
      try {
        const created = await api.post<LookupItem>('/v1/master/companies', { name: option.name });
        onChange({ id: created.id, name: created.name });
      } catch (err) {
        setError(errorMessage(err));
        return;
      } finally {
        setBusy(false);
      }
    }
    setText('');
    setResults([]);
    setOpen(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!open && event.key === 'ArrowDown') {
      setOpen(true);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((i) => Math.min(i + 1, options.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (event.key === 'Enter' && open && options[active]) {
      event.preventDefault();
      void choose(options[active]!);
    } else if (event.key === 'Escape') {
      setOpen(false);
    }
  }

  if (value) {
    return (
      <div className="flex h-10 items-center justify-between gap-2 rounded-[var(--radius-control)] border border-input bg-surface pl-3 pr-1">
        <span className="truncate text-[15px] font-medium">{value.name}</span>
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Change company (${value.name})`}
          onClick={() => {
            onChange(null);
            setTimeout(() => inputRef.current?.focus(), 0);
          }}
        >
          <X aria-hidden="true" /> Change
        </Button>
      </div>
    );
  }

  const showList = open && options.length > 0;
  return (
    <div className="relative">
      <Input
        id={id}
        ref={inputRef}
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList ? `${listId}-${active}` : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        autoComplete="off"
        placeholder={placeholder}
        value={text}
        disabled={busy}
        onChange={(event) => {
          setText(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={onKeyDown}
      />
      {showList ? (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-[var(--radius-control)] border border-line bg-surface py-1 shadow-lg"
        >
          {options.map((option, index) => (
            <li
              key={option.kind === 'company' ? option.company.id : 'create'}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              className={cn(
                'cursor-pointer px-3 py-2 text-[15px]',
                index === active ? 'bg-accent' : '',
              )}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActive(index)}
              onClick={() => void choose(option)}
            >
              {option.kind === 'company' ? (
                <>
                  <span className="font-medium">{option.company.name}</span>
                  {normalizeCompanyName(option.company.matchedAlias) !==
                  normalizeCompanyName(option.company.name) ? (
                    <span className="text-muted">
                      {' '}
                      · also known as {option.company.matchedAlias}
                    </span>
                  ) : null}
                  {option.company.city ? (
                    <span className="block text-sm text-muted">{option.company.city.name}</span>
                  ) : null}
                </>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-brand">
                  <Plus className="size-4" aria-hidden="true" /> Add “{option.name}” as a new
                  company
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {error ? <p className="mt-1 text-sm text-danger">{error}</p> : null}
    </div>
  );
}
