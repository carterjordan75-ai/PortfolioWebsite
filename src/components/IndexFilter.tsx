'use client'

// The index's filter vocabulary — the sliders button, the wordmark's X
// used as the pick mark, and a filter column — shared by Index and Misc.

/** Sliders glyph for the filter button — outline, follows text colour. */
export function FilterIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={1.8} strokeLinecap="round" aria-hidden>
      <path d="M6 4v16M12 4v16M18 4v16" />
      <circle cx="6" cy="15" r="2.2" fill="currentColor" />
      <circle cx="12" cy="8" r="2.2" fill="currentColor" />
      <circle cx="18" cy="13" r="2.2" fill="currentColor" />
    </svg>
  )
}

/** The logo's X — the rounded cross from the wordmark. */
export function MarkX({ size = 18 }: { size?: number | string }) {
  return (
    <svg width={size} height={size} viewBox="-235 -235 470 470" aria-hidden>
      <path d="M101,61L140,61A61,61,0,0,0,140,-61L101,-61A40,40,0,0,1,61,-101L61,-140A61,61,0,0,0,-61,-140L-61,-101A40,40,0,0,1,-101,-61L-140,-61A61,61,0,0,0,-140,61L-101,61A40,40,0,0,1,-61,101L-61,140A61,61,0,0,0,61,140L61,101A40,40,0,0,1,101,61Z" transform="rotate(45)" fill="currentColor" />
    </svg>
  )
}

/**
 * One column of the filter panel, in the index's own voice: a small
 * [bracketed] label like the counts above the list, options set like
 * list rows, and the wordmark's two letters as the marks — X is the
 * pick (in the group's index colour), O is everything else.
 */
export function FilterGroup<T extends string>({ title, options, value, onPick, color, fg60 }: {
  title: string
  options: Array<{ value: T; label: string; count?: number }>
  value: T
  onPick: (v: T) => void
  color: string
  fg60: string
}) {
  return (
    <div role="radiogroup" aria-label={title} className="min-w-0">
      <div className="text-[10px] tracking-[0.15em] uppercase mb-5" style={{ color: fg60 }}>[{title}]</div>
      {options.map(o => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            role="radio"
            aria-checked={on}
            onClick={() => onPick(o.value)}
            className="group flex items-center gap-3 py-[1px] text-left"
          >
            <span className="w-[18px] h-[18px] shrink-0 flex items-center justify-center" style={{ color: on ? color : undefined }}>
              {on ? <MarkX /> : (
                <span className="block w-[15px] h-[15px] rounded-full opacity-40 group-hover:opacity-100 transition-opacity"
                  style={{ border: '3.5px solid currentColor' }} />
              )}
            </span>
            <span
              className={`text-[22px] font-black uppercase tracking-[0.02em] leading-[1.15] transition-opacity ${on ? '' : 'opacity-40 group-hover:opacity-100'}`}
            >
              {o.label}
            </span>
            {o.count !== undefined && (
              <span className="text-[10px] tracking-[0.15em] self-start mt-1" style={{ color: fg60 }}>[{o.count}]</span>
            )}
          </button>
        )
      })}
    </div>
  )
}
