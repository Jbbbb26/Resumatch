import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { filterLocationOptions, findLocationOption } from '../../data/phLocationOptions';

/**
 * Searchable dropdown of Philippine cities and provinces, grouped by region.
 *
 * mode="place"  (profiles, job posts): the value must come from the list and is
 *               stored as "City, Province" (or the province name).
 * mode="search" (job search): picks a short name such as "Makati", and typed
 *               text is still used as a free-text search.
 */
export function PhLocationSelect({
  value = '', onChange, mode = 'place', includeRemote = false, placeholder = 'Select a city or province',
  isDarkMode = false, id, ariaLabel, invalid = false, describedBy, className = '', inputClassName = '', disabled = false,
}) {
  const autoId = useId();
  const inputId = id || `ph-location-${autoId}`;
  const listId = `${inputId}-list`;
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [rect, setRect] = useState(null);

  const options = useMemo(() => filterLocationOptions(query, { includeRemote }), [query, includeRemote]);
  const selected = findLocationOption(value);
  const display = mode === 'search' ? value : (selected?.value || value);

  const place = () => {
    const box = inputRef.current?.getBoundingClientRect();
    if (box) setRect({ left: box.left, top: box.bottom + 4, width: Math.max(box.width, 288), bottomSpace: window.innerHeight - box.bottom });
  };
  useLayoutEffect(() => { if (open) place(); }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const update = () => place();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => { window.removeEventListener('resize', update); window.removeEventListener('scroll', update, true); };
  }, [open]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const openList = () => {
    if (disabled) return;
    setQuery(mode === 'search' ? value : '');
    setActive(0);
    setOpen(true);
  };
  const close = () => { setOpen(false); setQuery(''); };
  const choose = (option) => {
    onChange(mode === 'search' ? option.searchValue : option.value);
    close();
  };

  const onKeyDown = (event) => {
    if (!open && ['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) {
      if (event.key !== 'Enter' || mode === 'place') { event.preventDefault(); openList(); }
      return;
    }
    if (!open) return;
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive((index) => Math.min(index + 1, options.length - 1)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive((index) => Math.max(index - 1, 0)); }
    else if (event.key === 'Enter') {
      event.preventDefault();
      if (options[active] && (mode === 'place' || query.trim())) choose(options[active]);
      else close();
    } else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
    else if (event.key === 'Tab') close();
  };

  const onInput = (text) => {
    setQuery(text);
    setActive(0);
    if (!open) setOpen(true);
    if (mode === 'search') onChange(text);
  };

  const panel = isDarkMode ? 'border-white/10 bg-[#0d1622] text-slate-200' : 'border-slate-200 bg-white text-slate-800';
  const muted = isDarkMode ? 'text-slate-500' : 'text-slate-400';
  const grouped = !query.trim();
  const maxHeight = rect ? Math.max(160, Math.min(320, rect.bottomSpace - 16)) : 320;

  return (
    <div className={`relative flex min-w-0 items-center ${className}`}>
      <input
        ref={inputRef}
        id={inputId}
        type="text"
        role="combobox"
        autoComplete="off"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && options[active] ? `${listId}-${active}` : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        disabled={disabled}
        value={open ? query : display}
        placeholder={open && mode === 'place' && display ? display : placeholder}
        onFocus={openList}
        onClick={() => { if (!open) openList(); }}
        onChange={(event) => onInput(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={close}
        className={`min-w-0 flex-1 pr-14 ${inputClassName}`}
      />
      <div className="pointer-events-none absolute right-2 flex items-center gap-0.5">
        {value && !disabled && (
          <button type="button" tabIndex={-1} aria-label="Clear location"
            onMouseDown={(event) => { event.preventDefault(); onChange(''); close(); }}
            className={`pointer-events-auto rounded p-1 ${isDarkMode ? 'text-slate-500 hover:text-slate-200' : 'text-slate-400 hover:text-slate-700'}`}>
            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2.5" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        )}
        <svg className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''} ${muted}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
      </div>

      {open && rect && createPortal(
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label="Philippine locations"
          onMouseDown={(event) => event.preventDefault()}
          style={{ position: 'fixed', left: Math.min(rect.left, window.innerWidth - rect.width - 8), top: rect.top, width: rect.width, maxHeight }}
          className={`z-[200] overflow-y-auto rounded-xl border p-1 text-sm shadow-2xl ${panel}`}
        >
          {options.length === 0 && (
            <li className={`px-3 py-3 text-xs ${muted}`}>
              No Philippine city or province matches "{query}".{mode === 'search' ? ' Press Enter to search for it anyway.' : ' Try the province name instead.'}
            </li>
          )}
          {options.map((option, index) => {
            const showRegion = grouped && option.region && option.region !== options[index - 1]?.region;
            const isSelected = selected?.key === option.key;
            return [
              showRegion && (
                <li key={`h-${option.region}`} role="presentation" className={`sticky top-0 z-10 px-3 pb-1 pt-2.5 text-[10px] font-bold uppercase tracking-wider ${muted} ${isDarkMode ? 'bg-[#0d1622]' : 'bg-white'}`}>
                  {option.region}
                </li>
              ),
              <li
                key={option.key}
                id={`${listId}-${index}`}
                data-index={index}
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(option)}
                className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg py-2 pr-3 ${grouped && option.type === 'city' ? 'pl-7' : 'pl-3'} ${index === active
                  ? isDarkMode ? 'bg-white/10' : 'bg-orange-50'
                  : ''}`}
              >
                <span className="min-w-0">
                  <span className={`block truncate ${option.type === 'city' ? '' : 'font-semibold'}`}>{option.label}</span>
                  {!grouped && <span className={`block truncate text-[11px] ${muted}`}>{option.detail}</span>}
                </span>
                {isSelected
                  ? <svg className="h-4 w-4 shrink-0 text-[#ea6036]" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2.5" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                  : grouped && option.type !== 'city' && <span className={`shrink-0 text-[10px] ${muted}`}>{option.type === 'remote' ? '' : 'All of province'}</span>}
              </li>,
            ];
          })}
        </ul>,
        document.body,
      )}
    </div>
  );
}
