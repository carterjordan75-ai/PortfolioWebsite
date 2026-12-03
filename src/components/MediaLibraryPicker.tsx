'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'

/**
 * Drawer-style picker that lists every media file already in the project's
 * Vercel Blob store, lets the user multi-select, and returns the picks as
 * `{ name, url }` pairs the same shape the upload flow produces.
 *
 * Used from the inline project drawer (ProjectMediaPanel) to pull existing
 * home videos / misc clips / other projects' media into the current project
 * without re-uploading, and from the Home Page panel both to append clips
 * and — in `single` mode, scoped to a project folder — to swap the file
 * behind one home row.
 *
 * Two views:
 *   - grid (default): thumbnails, built for picking.
 *   - list (☰): one row per file with its FULL name, section, size and the
 *     date it was added — plus rename (✎) and move-to-section (⤷) controls.
 *     Those call /api/media-manage, which copies the blob, rewrites every
 *     admin document that referenced the old URL, then retires the old
 *     file — so a rename never breaks the pages using the file.
 *
 * Important: items added this way SHARE the Blob URL with their original
 * location, which is why no admin remove/replace flow deletes blobs any
 * more (the Storage manager, which cross-checks references, is the only
 * deleter).
 */

type StorageItem = {
  pathname: string
  url: string
  size: number
  uploadedAt?: string
  referenced?: boolean
}

export const MEDIA_EXT = /\.(jpe?g|png|gif|webp|avif|svg|mp4|webm|mov|m4v)$/i
const VIDEO_EXT = /\.(mp4|webm|mov|m4v)$/i

// Folders whose references live in their own stores (look meta blobs, the
// dailies DB) — /api/media-manage refuses them, so the UI doesn't offer.
const RESERVED_PREFIX = /^media\/(look|look-pins|dailies)\//

export function formatSize(n: number): string {
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

export function formatDate(iso?: string): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })
}

/**
 * Group items by their top-level Blob folder so the user can filter by
 * source — e.g. only show home videos, or only show another project's
 * media. The pathname looks like `media/<section>/<file>` so the second
 * segment is the section.
 */
export function sectionOf(pathname: string): string {
  const parts = pathname.split('/')
  if (parts[0] !== 'media') return parts[0] || 'other'
  // For projects, surface the slug too so each project is its own group.
  if (parts[1] === 'projects' && parts[2]) return `projects/${parts[2]}`
  return parts[1] || 'other'
}

const manageable = (it: StorageItem): boolean =>
  /^https?:\/\//.test(it.url) && it.pathname.startsWith('media/') && !RESERVED_PREFIX.test(it.pathname)

export default function MediaLibraryPicker({
  open,
  onClose,
  onSelect,
  single = false,
  confirmLabel,
  initialSection,
  initialType,
  onMutated,
}: {
  open: boolean
  onClose: () => void
  onSelect: (items: { name: string; url: string }[]) => void
  // Single-select mode (replace flows): clicking a tile moves the
  // selection to it instead of toggling it into a set, and onSelect
  // always receives exactly one item.
  single?: boolean
  // Text for the confirm button; the default advertises the multi-add
  // flow ("+ Add N to project").
  confirmLabel?: string
  // Filters applied each time the drawer opens — e.g. a home-row replace
  // opens scoped to that video's project folder ("projects/<slug>"),
  // videos only. Both stay user-changeable; a section that has no files
  // in the store falls back to "all".
  initialSection?: string
  initialType?: 'all' | 'video' | 'image'
  // A rename or move changed URLs server-side (including inside saved
  // admin documents). Hosts use this to refetch whatever list they hold,
  // so they don't keep stale URLs in local state.
  onMutated?: () => void
}) {
  const [items, setItems] = useState<StorageItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [filter, setFilter] = useState('')
  const [section, setSection] = useState<string>('all')
  const [typeFilter, setTypeFilter] = useState<'all' | 'video' | 'image'>('all')
  const [view, setView] = useState<'grid' | 'list'>('grid')
  // Default-on so we hide orphan duplicates by default. Unchecking shows
  // every Blob in the store including unreferenced ones (useful if the
  // user knows there's a file they want that no admin state currently
  // points at).
  const [referencedOnly, setReferencedOnly] = useState(true)

  // Rename / move editor — one at a time, pinned under the toolbar.
  const [manage, setManage] = useState<{ mode: 'rename' | 'move'; item: StorageItem } | null>(null)
  const [manageValue, setManageValue] = useState('')
  const [manageBusy, setManageBusy] = useState(false)
  const [manageError, setManageError] = useState<string | null>(null)
  const [manageNote, setManageNote] = useState<string | null>(null)
  // Extra move targets: every project gets a folder offer even if nothing
  // is stored under it yet. Fetched once, the first time a move opens.
  const [projectSections, setProjectSections] = useState<string[] | null>(null)

  // Each open starts from the caller's filters, not wherever the last
  // open left off — the same drawer serves "add from anywhere" and
  // "replace from this project's folder", and a stale filter would make
  // the second look empty or wrongly wide.
  useEffect(() => {
    if (!open) return
    setSection(initialSection ?? 'all')
    setTypeFilter(initialType ?? 'all')
    setFilter('')
    setSelected(new Set())
    setManage(null)
    setManageError(null)
    setManageNote(null)
  }, [open, initialSection, initialType])

  // Fetch once per open (and again after a rename/move). Reuses the
  // existing /api/storage-list endpoint that the admin Storage panel uses,
  // so any blob in the store is pickable.
  const load = useCallback(() => {
    setLoading(true)
    setError(null)
    fetch('/api/storage-list')
      .then(r => r.json())
      .then(data => {
        if (data.error) { setError(String(data.error)); return }
        const all = (data.items || []) as StorageItem[]
        // Only show actual media files. Filter out JSON metadata blobs etc.
        setItems(all.filter(it => MEDIA_EXT.test(it.pathname)))
      })
      .catch(err => setError(String(err)))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    if (!open) return
    load()
  }, [open, load])

  // Unique section list for the dropdown — derived from current items.
  const sectionOptions = useMemo(() => {
    const set = new Set<string>()
    for (const it of items) set.add(sectionOf(it.pathname))
    return ['all', ...Array.from(set).sort()]
  }, [items])

  // A requested section the store has no files under (a project whose
  // media all lives in shared folders, say) would render an empty grid
  // over a blank dropdown — widen to "all" instead.
  useEffect(() => {
    if (!open || loading || items.length === 0) return
    if (section !== 'all' && !sectionOptions.includes(section)) setSection('all')
  }, [open, loading, items.length, section, sectionOptions])

  const visible = useMemo(() => {
    const q = filter.toLowerCase().trim()
    return items
      .filter(it => !referencedOnly || it.referenced)
      .filter(it => section === 'all' || sectionOf(it.pathname) === section)
      .filter(it => typeFilter === 'all'
        || (typeFilter === 'video' && VIDEO_EXT.test(it.pathname))
        || (typeFilter === 'image' && !VIDEO_EXT.test(it.pathname)))
      .filter(it => !q || it.pathname.toLowerCase().includes(q))
  }, [items, filter, section, typeFilter, referencedOnly])

  const toggle = (url: string) => {
    setSelected(prev => {
      if (single) return prev.has(url) ? new Set<string>() : new Set([url])
      const next = new Set(prev)
      if (next.has(url)) next.delete(url); else next.add(url)
      return next
    })
  }

  const selectAllVisible = () => setSelected(new Set(visible.map(it => it.url)))
  const clearSelected = () => setSelected(new Set())

  const handleAdd = () => {
    const chosen = visible
      .filter(it => selected.has(it.url))
      .map(it => ({
        name: it.pathname.split('/').pop() || 'file',
        url: it.url,
      }))
    if (chosen.length === 0) return
    onSelect(chosen)
    clearSelected()
    onClose()
  }

  // ── rename / move ─────────────────────────────────────────────────

  const openManage = (mode: 'rename' | 'move', item: StorageItem) => {
    setManage({ mode, item })
    setManageError(null)
    setManageNote(null)
    if (mode === 'rename') {
      const name = item.pathname.split('/').pop() || ''
      setManageValue(name.replace(/\.[^.]+$/, ''))
    } else {
      setManageValue(sectionOf(item.pathname))
      if (projectSections === null) {
        fetch('/api/projects', { cache: 'no-store' })
          .then(r => r.json())
          .then(d => {
            const slugs = ((d.projects || []) as Array<{ slug?: string }>)
              .map(p => (typeof p.slug === 'string' ? p.slug : ''))
              .filter(s => /^[a-z0-9-]+$/.test(s))
            setProjectSections(slugs.map(s => `projects/${s}`))
          })
          .catch(() => setProjectSections([]))
      }
    }
  }

  const moveOptions = useMemo(() => {
    const set = new Set<string>()
    for (const it of items) {
      if (!it.pathname.startsWith('media/')) continue
      const s = sectionOf(it.pathname)
      if (!RESERVED_PREFIX.test(`media/${s}/`)) set.add(s)
    }
    for (const s of projectSections ?? []) set.add(s)
    set.add('home-videos')
    set.add('misc')
    return Array.from(set).sort()
  }, [items, projectSections])

  const runManage = async () => {
    if (!manage || manageBusy) return
    setManageBusy(true)
    setManageError(null)
    try {
      const res = await fetch('/api/media-manage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          manage.mode === 'rename'
            ? { action: 'rename', url: manage.item.url, toName: manageValue }
            : { action: 'move', url: manage.item.url, toSection: manageValue },
        ),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.error) throw new Error(String(data.error || `HTTP ${res.status}`))
      setManage(null)
      setManageNote(
        data.unchanged
          ? 'Nothing to change.'
          : `✓ ${manage.mode === 'rename' ? 'Renamed' : 'Moved'} — ${data.refsUpdated || 0} reference${(data.refsUpdated || 0) === 1 ? '' : 's'} updated`,
      )
      setTimeout(() => setManageNote(null), 3200)
      load()
      if (!data.unchanged) onMutated?.()
    } catch (err) {
      setManageError(err instanceof Error ? err.message : String(err))
    } finally {
      setManageBusy(false)
    }
  }

  const nameOf = (it: StorageItem) => it.pathname.split('/').pop() || it.pathname

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-[10020]"
            style={{ background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(3px)' }}
          />
          <motion.aside
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ duration: 0.3, ease: [0.32, 0.72, 0, 1] }}
            className="fixed top-0 left-0 bottom-0 z-[10021] flex flex-col"
            style={{
              width: 'min(600px, 96vw)',
              background: '#111',
              color: '#fff',
              borderRight: '1px solid rgba(255,255,255,0.08)',
              boxShadow: '10px 0 40px rgba(0,0,0,0.5)',
            }}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
              <div>
                <h3 className="text-[12px] font-bold uppercase tracking-[0.12em]">Media Library</h3>
                <p className="text-white/40 text-[8px] mt-1 uppercase tracking-[0.1em]">
                  {loading ? 'Loading…' : `${visible.length} of ${items.length} files · pick to reuse · list view to rename / move`}
                </p>
              </div>
              <button
                onClick={onClose}
                className="w-8 h-8 rounded-full flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10"
              >✕</button>
            </div>

            {/* Filters */}
            <div className="flex flex-wrap items-center gap-2 px-5 py-3 border-b border-white/8 text-[8px] uppercase tracking-[0.1em]">
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="filter by filename…"
                className="flex-1 min-w-[120px] px-2 py-1.5 rounded bg-white/5 border border-white/10 text-white/80 placeholder-white/25 outline-none focus:border-white/25 text-[10px] tracking-normal normal-case"
              />
              <select
                value={section}
                onChange={(e) => setSection(e.target.value)}
                className="px-2 py-1.5 rounded bg-white/5 border border-white/10 text-white/70 outline-none cursor-pointer text-[9px]"
              >
                {sectionOptions.map(s => (
                  <option key={s} value={s} className="bg-zinc-900">{s}</option>
                ))}
              </select>
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as 'all' | 'video' | 'image')}
                className="px-2 py-1.5 rounded bg-white/5 border border-white/10 text-white/70 outline-none cursor-pointer text-[9px]"
              >
                <option value="all" className="bg-zinc-900">all types</option>
                <option value="video" className="bg-zinc-900">videos</option>
                <option value="image" className="bg-zinc-900">images</option>
              </select>
              {/* Default-on. Hides orphan blobs (leftovers from re-uploads,
                  files no admin state currently references). Uncheck to
                  rummage through the full Blob store. */}
              <label className="flex items-center gap-1.5 text-white/65 cursor-pointer select-none text-[9px]">
                <input
                  type="checkbox"
                  checked={referencedOnly}
                  onChange={(e) => setReferencedOnly(e.target.checked)}
                  className="accent-blue-400"
                />
                In-use only
              </label>
              {/* Grid for picking; list for reading full names, dates and
                  managing files. */}
              <div className="flex rounded overflow-hidden border border-white/15">
                {(['grid', 'list'] as const).map(v => (
                  <button
                    key={v}
                    onClick={() => setView(v)}
                    className="px-2 py-1 text-[10px] leading-none"
                    style={{
                      background: view === v ? 'rgba(255,255,255,0.18)' : 'transparent',
                      color: view === v ? '#fff' : 'rgba(255,255,255,0.45)',
                    }}
                    title={v === 'grid' ? 'Grid view' : 'List view — full names, dates, rename & move'}
                    aria-label={v === 'grid' ? 'Grid view' : 'List view'}
                  >
                    {v === 'grid' ? '⊞' : '☰'}
                  </button>
                ))}
              </div>
            </div>

            {/* Bulk toolbar */}
            <div className="flex items-center gap-2 px-5 py-2 border-b border-white/8 text-[8px] uppercase tracking-[0.1em]">
              <span className="text-white/70 font-bold">{selected.size} selected</span>
              <button onClick={clearSelected} disabled={selected.size === 0} className="text-white/40 hover:text-white disabled:opacity-30">clear</button>
              {!single && (
                <button onClick={selectAllVisible} className="text-white/60 hover:text-white">select visible</button>
              )}
              {manageNote && <span className="text-emerald-400/80 normal-case tracking-normal">{manageNote}</span>}
              <div className="flex-1" />
              <button
                onClick={handleAdd}
                disabled={selected.size === 0}
                className="px-3 py-1.5 rounded-full text-[8px] font-bold text-white bg-blue-500/85 hover:bg-blue-500 disabled:opacity-30 disabled:cursor-not-allowed"
              >
                {confirmLabel ?? `+ Add ${selected.size} to project`}
              </button>
            </div>

            {/* Rename / move editor — one file at a time. The operation
                rewrites every admin document that referenced the old URL,
                so nothing on the site keeps pointing at the old name. */}
            {manage && (
              <div className="px-5 py-3 border-b border-white/10 bg-white/4 space-y-2">
                <p className="text-[8px] uppercase tracking-[0.12em] text-white/55 font-bold">
                  {manage.mode === 'rename' ? 'Rename file' : 'Move to section'}
                </p>
                <p className="text-[9px] text-white/45 font-mono break-all">{manage.item.pathname}</p>
                <div className="flex items-center gap-2">
                  {manage.mode === 'rename' ? (
                    <>
                      <input
                        type="text"
                        value={manageValue}
                        autoFocus
                        onChange={(e) => setManageValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void runManage()
                          if (e.key === 'Escape') setManage(null)
                        }}
                        className="flex-1 px-2 py-1.5 rounded bg-white/5 border border-white/15 text-white/90 outline-none focus:border-white/30 text-[11px]"
                        placeholder="new-file-name"
                      />
                      <span className="text-white/40 text-[10px] font-mono flex-shrink-0">
                        {(/\.[^.]+$/.exec(manage.item.pathname)?.[0] || '').toLowerCase()}
                      </span>
                    </>
                  ) : (
                    <select
                      value={manageValue}
                      onChange={(e) => setManageValue(e.target.value)}
                      className="flex-1 px-2 py-1.5 rounded bg-white/5 border border-white/15 text-white/90 outline-none cursor-pointer text-[11px]"
                    >
                      {moveOptions.map(s => (
                        <option key={s} value={s} className="bg-zinc-900">{s}</option>
                      ))}
                    </select>
                  )}
                  <button
                    onClick={() => void runManage()}
                    disabled={manageBusy || !manageValue.trim()}
                    className="px-3 py-1.5 rounded-full text-[8px] uppercase tracking-[0.1em] font-bold text-white bg-blue-500/85 hover:bg-blue-500 disabled:opacity-40"
                  >
                    {manageBusy ? '…' : manage.mode === 'rename' ? 'Rename' : 'Move'}
                  </button>
                  <button
                    onClick={() => setManage(null)}
                    disabled={manageBusy}
                    className="px-2.5 py-1.5 rounded-full text-[8px] uppercase tracking-[0.1em] font-bold text-white/55 border border-white/20 hover:bg-white/10"
                  >
                    Cancel
                  </button>
                </div>
                <p className="text-[8px] text-white/35">
                  Every page and project pointing at this file is repointed automatically.
                </p>
                {manageError && <p className="text-red-400 text-[9px]">✗ {manageError}</p>}
              </div>
            )}

            {/* Grid / list */}
            <div className="flex-1 overflow-y-auto p-3">
              {loading && (
                <p className="text-white/40 text-[9px] py-8 text-center">Loading library…</p>
              )}
              {error && (
                <p className="text-red-400 text-[9px] py-4">✗ {error}</p>
              )}
              {!loading && !error && visible.length === 0 && (
                <p className="text-white/30 text-[9px] py-8 text-center">No files match the current filters.</p>
              )}

              {view === 'grid' && (
                <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))' }}>
                  {visible.map((it) => {
                    const isSel = selected.has(it.url)
                    const isVideo = VIDEO_EXT.test(it.pathname)
                    return (
                      <button
                        key={it.url}
                        onClick={() => toggle(it.url)}
                        className={`relative aspect-square overflow-hidden rounded-lg border text-left transition-all ${
                          isSel ? 'border-blue-400 ring-2 ring-blue-400/40' : 'border-white/10 hover:border-white/30'
                        }`}
                        style={{ background: '#000' }}
                        title={`${nameOf(it)}${formatDate(it.uploadedAt) ? ` · added ${formatDate(it.uploadedAt)}` : ''}`}
                      >
                        {isVideo ? (
                          <video src={it.url} muted className="absolute inset-0 w-full h-full object-cover" />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={it.url} alt="" className="absolute inset-0 w-full h-full object-cover" loading="lazy" />
                        )}
                        {/* Tag indicating section + size. Orphan badge shows
                            for unreferenced Blobs (only visible when "In-use
                            only" is unchecked). */}
                        <div className="absolute bottom-0 left-0 right-0 px-1.5 py-1 bg-gradient-to-t from-black/85 to-transparent">
                          <div className="text-[7px] text-white/85 truncate font-mono">{nameOf(it)}</div>
                          <div className="flex items-center justify-between">
                            <span className="text-[7px] uppercase tracking-[0.08em] text-white/60 font-bold truncate">
                              {sectionOf(it.pathname)}
                            </span>
                            <span className="text-[7px] text-white/50 ml-1 flex-shrink-0">
                              {it.size > 0 ? formatSize(it.size) : 'static'}
                            </span>
                          </div>
                        </div>
                        {!it.referenced && (
                          <div
                            className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-sm text-[6px] uppercase tracking-[0.1em] font-bold"
                            style={{ background: 'rgba(245,158,11,0.85)', color: '#000' }}
                            title="No admin state currently references this file"
                          >
                            orphan
                          </div>
                        )}
                        {/* Selected indicator */}
                        <div
                          className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full flex items-center justify-center transition-all"
                          style={{
                            background: isSel ? 'rgb(59, 130, 246)' : 'rgba(0,0,0,0.55)',
                            border: `1px solid ${isSel ? 'rgb(59, 130, 246)' : 'rgba(255,255,255,0.4)'}`,
                            color: '#fff',
                          }}
                        >
                          {isSel && <span className="text-[10px] font-bold">✓</span>}
                        </div>
                      </button>
                    )
                  })}
                </div>
              )}

              {view === 'list' && (
                <div className="space-y-1.5">
                  {visible.map((it) => {
                    const isSel = selected.has(it.url)
                    const isVideo = VIDEO_EXT.test(it.pathname)
                    const date = formatDate(it.uploadedAt)
                    const canManage = manageable(it)
                    return (
                      <div
                        key={it.url}
                        onClick={() => toggle(it.url)}
                        className={`flex items-center gap-3 p-2 rounded-lg border cursor-pointer transition-all ${
                          isSel ? 'border-blue-400 bg-blue-400/10' : 'border-white/8 bg-white/3 hover:bg-white/6'
                        }`}
                      >
                        <div className="w-11 h-11 rounded overflow-hidden bg-black flex-shrink-0">
                          {isVideo ? (
                            <video src={it.url} muted className="w-full h-full object-cover" />
                          ) : (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={it.url} alt="" className="w-full h-full object-cover" loading="lazy" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-white/85 text-[10px] font-mono break-all leading-snug">{nameOf(it)}</p>
                          <p className="text-white/40 text-[8px] uppercase tracking-[0.08em] mt-0.5">
                            {sectionOf(it.pathname)}
                            {it.size > 0 ? ` · ${formatSize(it.size)}` : ' · static file'}
                            {date ? ` · added ${date}` : ''}
                            {!it.referenced && <span className="text-amber-400/90"> · orphan</span>}
                          </p>
                        </div>
                        {canManage ? (
                          <div className="flex items-center gap-1 flex-shrink-0">
                            <button
                              onClick={(e) => { e.stopPropagation(); openManage('rename', it) }}
                              className="px-2 py-1 rounded text-[9px] text-blue-300/75 border border-blue-300/25 hover:bg-blue-400/10"
                              title="Rename this file (updates every page using it)"
                              aria-label="Rename"
                            >
                              ✎
                            </button>
                            <button
                              onClick={(e) => { e.stopPropagation(); openManage('move', it) }}
                              className="px-2 py-1 rounded text-[9px] text-blue-300/75 border border-blue-300/25 hover:bg-blue-400/10"
                              title="Move to another section / project folder (updates every page using it)"
                              aria-label="Move"
                            >
                              ⤷
                            </button>
                          </div>
                        ) : (
                          <span
                            className="text-white/25 text-[7px] uppercase tracking-[0.1em] flex-shrink-0"
                            title="Static repo files and Look / Dailies media are managed elsewhere"
                          >
                            locked
                          </span>
                        )}
                        <div
                          className="w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0"
                          style={{
                            background: isSel ? 'rgb(59, 130, 246)' : 'rgba(0,0,0,0.55)',
                            border: `1px solid ${isSel ? 'rgb(59, 130, 246)' : 'rgba(255,255,255,0.35)'}`,
                          }}
                        >
                          {isSel && <span className="text-[10px] font-bold">✓</span>}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  )
}
