'use client'

import { MailIcon, InstagramIcon, CopyrightIcon } from '@/components/FooterIcons'
import { projectHref } from '@/lib/projectUrl'
import { formatTags, orderTags } from '@/lib/tagOrder'

import { useState, useEffect, useMemo, useCallback, useRef, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { motion, AnimatePresence } from 'framer-motion'
import { projects } from '@/data/projects'
import PageTransition from '@/components/PageTransition'
import FooterBlurb from '@/components/FooterBlurb'
import PageLoader from '@/components/PageLoader'
import EmailPopup from '@/components/EmailPopup'
import AdminPortal from '@/components/AdminPortal'
import { useDarkMode } from '@/contexts/DarkModeContext'
import { useEditMode } from '@/contexts/EditModeContext'
import EditableText from '@/components/EditableText'
import MediaLibraryPicker from '@/components/MediaLibraryPicker'
import { upload } from '@vercel/blob/client'
import { prepareForUpload } from '@/lib/convertVideo'

// 'featured' is the curated order (featured as arranged in the admin,
// archive newest first); the rest apply to both groups.
type SortKey = 'featured' | 'newest' | 'oldest' | 'brand'

import { hoverColors } from '@/lib/indexPalette'
import { FilterIcon, FilterGroup, MarkX } from '@/components/IndexFilter'

type PreviewMedia = { path?: string; hidden?: boolean }
type IndexProject = typeof projects[0] & { media?: PreviewMedia[]; indexPreview?: string }

/** indexPreview value meaning "don't show this project's media here". */
const NO_PREVIEW = 'none'

const isPlaceholder = (u?: string) => !u || u.startsWith('/placeholder')
const isVideo = (u: string) => /\.(mp4|webm|mov|m4v)(\?|$)/i.test(u)

/** Project name for the list. Some projects have no separate title ("-")
 *  or repeat the brand as the title; those show the brand as the name and
 *  leave the Brand cell empty instead of saying it twice. */
const nameOf = (p: { title: string; client: string }) =>
  !p.title || p.title.trim() === '-' ? p.client : p.title
/** What a row is called: the brand. Own work has no brand, so its client
 *  field holds its own name (Softboys, High Dive) — that is used as is. */
const rowName = (p: { title: string; client: string }) => p.client?.trim() || nameOf(p)

/** The one file that stands for a project in the index preview: the one
 *  picked in the admin if any, else its hero,
 *  else its thumbnail, else the first visible item on its page. Archive
 *  projects with only placeholders get null and show their caption alone. */
function previewOf(p: IndexProject): string | null {
  // Turned off in the media panel ("No preview"): show the stand-in card.
  if (p.indexPreview === NO_PREVIEW) return null
  // Chosen in the project's media panel ("Index" on a row) — wins.
  if (p.indexPreview) return p.indexPreview
  if (!isPlaceholder(p.heroMedia)) return p.heroMedia
  if (!isPlaceholder(p.thumbnail)) return p.thumbnail
  const m = (p.media || []).find(x => x.path && !x.hidden)
  return m?.path || null
}

/**
 * The left half of the index: whatever row the cursor is on, shown big,
 * with a catalogue-card caption under it (brand / *project* / category,
 * year). It holds the last row hovered rather than going blank between
 * rows, so moving down the list reads as flicking through the work.
 */
function IndexPreview({ project, fg60, card, compact = false }: {
  project: IndexProject | null
  fg60: string
  /** Edit mode: smaller square so the preview editor fits under it. */
  compact?: boolean
  /** Tint, ink and frosted backdrop video for the stand-in card. */
  card: { bg: string; ink: string; video: string | null }
}) {
  const src = project ? previewOf(project) : null
  return (
    // A square, as big as fits both the column and the screen height
    // (leaving room for the caption), centred in the left half.
    <div style={{ width: compact ? 'min(100%, calc(100vh - 26rem))' : 'min(100%, calc(100vh - 15rem))' }}>
      {/* Stacked in one grid cell so outgoing and incoming media overlap
          for the crossfade. Empty when the project has nothing to show. */}
      <div className="grid aspect-square overflow-hidden">
        <AnimatePresence initial={false}>
          {project && src && (
            <motion.div
              key={src}
              style={{ gridArea: '1 / 1' }}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
            >
              {isVideo(src) ? (
                <video
                  src={src}
                  muted
                  loop
                  autoPlay
                  playsInline
                  preload="auto"
                  className="block w-full h-full object-cover"
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={src} alt="" className="block w-full h-full object-cover" />
              )}
            </motion.div>
          )}
          {/* Stand-in for projects whose preview is switched off (or that
              have nothing to show): a flat square in the row's colour with
              the wordmark's X, so the left half never goes blank. */}
          {project && !src && (
            <motion.div
              key={`card-${project.slug}`}
              style={{ gridArea: '1 / 1', color: card.ink }}
              className="relative flex items-center justify-center overflow-hidden"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
            >
              {/* Frosted glass: another project's video, blurred past
                  recognition and tinted with the row colour. Scaled up so
                  the blur doesn't leave soft edges at the square's sides. */}
              {card.video && (
                <video
                  key={card.video}
                  src={card.video}
                  muted
                  loop
                  autoPlay
                  playsInline
                  preload="auto"
                  aria-hidden
                  className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                  style={{ filter: 'blur(48px) saturate(1.4)', transform: 'scale(1.35)' }}
                />
              )}
              <div aria-hidden className="absolute inset-0" style={{ background: card.bg, opacity: card.video ? 0.55 : 1 }} />
              <motion.div
                className="relative"
                initial={{ rotate: -45, scale: 0.85 }}
                animate={{ rotate: 0, scale: 1 }}
                transition={{ type: 'spring', stiffness: 260, damping: 18 }}
                style={{ width: '22%' }}
              >
                <MarkX size="100%" />
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <div className="pt-4 min-h-[76px] text-[13px] leading-[1.35] uppercase tracking-[0.02em] font-black">
        {project && (
          <>
            <div>{project.client}</div>
            {nameOf(project) !== project.client && (
              <div className="italic normal-case text-[15px] tracking-normal">{project.title}</div>
            )}
            <div style={{ color: fg60 }}>{formatTags(project.tags)}, {project.year}</div>
          </>
        )}
      </div>
    </div>
  )
}

/**
 * Edit mode only: sits under the preview square and sets which file
 * stands for the hovered project there. Picks are queued as
 * `indexPreview` in pendingChanges and land with the toolbar's Save All,
 * like every other on-page edit. Uploads go to Blob straight away (the
 * URL has to exist before it can be picked) but are only referenced by
 * indexPreview, not added to the project page's media.
 */
function PreviewEditor({ project, fg60, editHref }: {
  project: IndexProject
  fg60: string
  /** Project page for featured rows; archive rows have none. */
  editHref: string | null
}) {
  const { addChange } = useEditMode()
  const [status, setStatus] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const current = project.indexPreview || ''
  const shown = previewOf(project)
  const media = (project.media || []).filter(m => m.path) as { path: string; hidden?: boolean }[]

  const pick = (value: string) => {
    addChange(project.slug, 'indexPreview', value)
    setStatus(value === NO_PREVIEW ? 'No preview — Save All to keep' : value ? 'Picked — Save All to keep' : 'Automatic — Save All to keep')
  }

  const onFile = async (file: File) => {
    setBusy(true)
    try {
      const ready = await prepareForUpload(file, setStatus, { video: 'hero' })
      const ext = (ready.name.match(/\.[^.]+$/)?.[0] || '').toLowerCase()
      const pathname = `media/projects/${project.slug}/index-preview-${Date.now().toString(36)}${ext}`
      setStatus(`Uploading ${ready.name}…`)
      const blob = await upload(pathname, ready, { access: 'public', handleUploadUrl: '/api/upload-token' })
      pick(blob.url)
      setStatus('Uploaded — Save All to keep')
    } catch (err) {
      setStatus(`Upload failed: ${err instanceof Error ? err.message : String(err)}`)
    }
    setBusy(false)
  }

  const btn = 'text-[10px] tracking-[0.15em] uppercase hover:opacity-100 transition-opacity disabled:opacity-30'
  const on = (v: boolean) => ({ opacity: v ? 1 : 0.55 })

  return (
    <div className="mt-3 pt-3 text-left" style={{ borderTop: '1px dashed rgba(59,130,246,0.5)' }}>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <span className="text-[10px] tracking-[0.15em] uppercase" style={{ color: fg60 }}>Index preview</span>
        <button className={btn} style={on(current === '')} onClick={() => pick('')} title="Hero, else thumbnail, else first visible item">[auto]</button>
        <button className={btn} style={on(current === NO_PREVIEW)} onClick={() => pick(NO_PREVIEW)} title="Show the stand-in card instead">[none]</button>
        <button className={btn} style={on(false)} disabled={busy} onClick={() => fileRef.current?.click()}>[upload]</button>
        <button className={btn} style={on(false)} disabled={busy} onClick={() => setLibraryOpen(true)}>[library]</button>
        {editHref && (
          // Client-side, so edit mode stays on for the project page.
          <Link className={btn} style={on(false)} href={editHref}>[edit project →]</Link>
        )}
      </div>
      {media.length > 0 && (
        <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1">
          {media.map(m => {
            const sel = shown === m.path
            return (
              <button
                key={m.path}
                onClick={() => pick(m.path)}
                className="relative flex-none w-12 h-12 overflow-hidden"
                style={{ outline: sel ? '2px solid rgb(59,130,246)' : 'none', outlineOffset: 1, opacity: m.hidden ? 0.45 : 1 }}
                title={m.hidden ? 'Hidden on the project page — can still be the index preview' : 'Use as index preview'}
              >
                {isVideo(m.path) ? (
                  <video src={`${m.path}#t=0.5`} muted playsInline preload="metadata" className="w-full h-full object-cover pointer-events-none" />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={m.path} alt="" className="w-full h-full object-cover" />
                )}
              </button>
            )
          })}
        </div>
      )}
      {status && <div className="mt-1 text-[10px] tracking-[0.1em] uppercase" style={{ color: fg60 }}>{status}</div>}
      <input
        ref={fileRef}
        type="file"
        accept="image/*,video/*"
        className="hidden"
        onChange={e => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = '' }}
      />
      <MediaLibraryPicker
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        single
        initialSection={`projects/${project.slug}`}
        confirmLabel="Use as index preview"
        onSelect={picks => { if (picks[0]) pick(picks[0].url); setLibraryOpen(false) }}
      />
    </div>
  )
}

// Wrap the page in a Suspense boundary so useSearchParams can read query
// params without forcing the whole tree out of static rendering.
export default function ArchivePage() {
  return (
    <Suspense fallback={null}>
      <ArchivePageInner />
    </Suspense>
  )
}

function ArchivePageInner() {
  const [sort, setSort] = useState<SortKey>('featured')
  const [category, setCategory] = useState<string>('all')
  const [showArchive, setShowArchive] = useState<'show' | 'hide'>('show')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [hoveredRow, setHoveredRow] = useState<string | null>(null)
  // Slug shown in the preview. Not cleared on mouse-leave, on purpose.
  const [activeSlug, setActiveSlug] = useState<string | null>(null)
  const [showEmail, setShowEmail] = useState(false)
  const [showAdmin, setShowAdmin] = useState(false)
  const [showLoader, setShowLoader] = useState(false)
  const [employmentData, setEmploymentData] = useState([
    { company: 'Meta', role: 'Senior 3D & AI Artist', year: '2026', link: 'https://meta.com' },
    { company: 'SouthSouthWest', role: 'Senior 3D Artist', year: '2025', link: 'https://southsouthwest.com.au' },
    { company: 'ANZ', role: 'Senior 3D Designer', year: '2024', link: 'https://anz.com.au' },
    { company: 'Time Based Arts', role: '3D Artist & Art Director', year: '2022–24', link: 'https://timebasedarts.com' },
    { company: 'Aardman Animations', role: '3D Modeller & Texture Artist', year: '2021–22', link: 'https://aardman.com' },
    { company: 'UNIT Film & TV', role: '3D Artist', year: '2019–20', link: '' },
  ])
  const [loaderTarget, setLoaderTarget] = useState<string | null>(null)
  const [adminProjects, setAdminProjects] = useState<typeof projects>([])
  const router = useRouter()
  const searchParams = useSearchParams()
  // `?cat=gen` flips the page to the generative-only variant. Same visual,
  // but EVERY project is rendered as a featured row (no archive section)
  // because generative projects don't have a published / unpublished
  // distinction yet — they're all hero-tier.
  const isGenView = searchParams?.get('cat') === 'gen'
  const { dark, fg, fg60, borderThick } = useDarkMode()

  const { editMode, pendingChanges } = useEditMode()

  // Fetch merged projects from API (code + admin overrides). Re-run after
  // an edit-mode Save so renamed rows show the saved name.
  const loadProjects = useCallback(() => {
    fetch('/api/projects', { cache: 'no-store' })
      .then(r => r.json())
      .then(data => {
        if (data.projects?.length) {
          const mapped = data.projects.map((p: Record<string, unknown>) => ({
            slug: p.slug as string,
            client: p.client as string,
            title: p.title as string,
            year: p.year as number,
            tags: (p.tags as string[]) || ['Motion'],
            featured: p.featured as boolean || false,
            type: (p.type as string) || 'media-forward',
            thumbnail: (p.thumbnail as string) || '/placeholder/thumb-1.svg',
            heroMedia: (p.heroMedia as string) || '/placeholder/hero-1.svg',
            brief: p.brief as string || undefined,
            role: p.role as string || undefined,
            category: (p.category as '3d' | 'gen' | undefined),
            media: (p.media as PreviewMedia[] | undefined) || [],
            indexPreview: (p.indexPreview as string) || undefined,
          }))
          setAdminProjects(mapped)
        }
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    loadProjects()
    window.addEventListener('admin-saved', loadProjects)
    return () => window.removeEventListener('admin-saved', loadProjects)
  }, [loadProjects])

  useEffect(() => {

    // Load employment data
    fetch('/api/pages')
      .then(r => r.json())
      .then(data => {
        const pages = data.pages || data
        if (pages['employment']?.jobs) {
          try { setEmploymentData(JSON.parse(pages['employment'].jobs)) } catch {}
        }
      })
      .catch(() => {})
  }, [])

  const handleFeaturedClick = (target: string) => {
    setLoaderTarget(target)
    setShowLoader(true)
  }

  const handleLoaderComplete = useCallback(() => {
    if (loaderTarget) {
      router.push(loaderTarget)
      setTimeout(() => {
        setShowLoader(false)
        setLoaderTarget(null)
      }, 600)
    } else {
      setShowLoader(false)
      setLoaderTarget(null)
    }
  }, [loaderTarget, router])

  // In Gen view, only generative projects are visible — and every one of
  // them is rendered as a "featured" row (full hover-colour treatment, no
  // archive section). Otherwise it's the regular split: featured + archive.
  const source = adminProjects.length > 0 ? adminProjects : projects

  // Every category tag in use, for the filter panel.
  const categories = useMemo(() => {
    const set = new Set<string>()
    for (const p of source) for (const t of p.tags || []) set.add(t)
    return orderTags(Array.from(set))
  }, [source])

  const inCategory = useCallback(
    (p: typeof projects[0]) => category === 'all' || ((p.tags || []) as string[]).includes(category),
    [category],
  )

  const sortBy = useCallback((list: typeof projects) => {
    const out = [...list]
    if (sort === 'brand') out.sort((a, b) => rowName(a).localeCompare(rowName(b)) || b.year - a.year)
    else if (sort === 'oldest') out.sort((a, b) => a.year - b.year || a.client.localeCompare(b.client))
    else out.sort((a, b) => b.year - a.year || a.client.localeCompare(b.client))
    return out
  }, [sort])

  const featured = useMemo(() => {
    const list = isGenView
      ? source.filter(p => (p as typeof source[0] & { category?: string }).category === 'gen')
      : source.filter((p) => p.featured)
    const filtered = list.filter(inCategory)
    return sort === 'featured' ? filtered : sortBy(filtered)
  }, [source, isGenView, inCategory, sort, sortBy])

  // Archive (non-featured) projects. Hidden in Gen view, or when the
  // filter panel says so.
  const archive = useMemo(() => {
    if (isGenView || showArchive === 'hide') return []
    return sortBy(source.filter((p) => !p.featured).filter(inCategory))
  }, [source, isGenView, showArchive, inCategory, sortBy])

  // Esc closes the filter panel.
  useEffect(() => {
    if (!filtersOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setFiltersOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [filtersOpen])

  const allProjects = useMemo(() => [...featured, ...archive], [featured, archive])

  const uniqueClients = new Set(allProjects.map((p) => p.client)).size

  // Before anything is hovered, open on the first project that has
  // something to show, so the left half is never an empty box.
  const activeProject = useMemo<IndexProject | null>(() => {
    const list = allProjects as IndexProject[]
    const p = list.find(p => p.slug === activeSlug)
      || list.find(p => previewOf(p))
      || null
    // Unsaved edit-mode picks show straight away.
    return p && pendingChanges[p.slug] ? { ...p, ...pendingChanges[p.slug] } : p
  }, [allProjects, activeSlug, pendingChanges])

  // The stand-in card takes the hovered row's colour (featured rows), or a
  // quiet grey for archive rows, which have no colour of their own.
  const previewCard = useMemo(() => {
    const fi = activeProject ? featured.findIndex(p => p.slug === activeProject.slug) : -1
    // Backdrop: a video from ANOTHER project, picked from the slug so the
    // same card always gets the same one.
    const videos = (allProjects as IndexProject[])
      .filter(p => p.slug !== activeProject?.slug)
      .map(previewOf)
      .filter((u): u is string => !!u && isVideo(u))
    let h = 0
    for (const c of activeProject?.slug || '') h = (h * 31 + c.charCodeAt(0)) >>> 0
    const video = videos.length ? videos[h % videos.length] : null
    return fi >= 0
      ? { bg: hoverColors[fi % hoverColors.length], ink: '#ffffff', video }
      : { bg: dark ? '#161616' : '#e8e8e8', ink: dark ? 'rgba(255,255,255,0.9)' : 'rgba(0,0,0,0.85)', video }
  }, [activeProject, featured, allProjects, dark])

  const bg = dark ? '#000000' : '#ffffff'

  // In Gen view there's no real "client" — these are personal/generative
  // projects — so the title takes the bold first-column slot and the
  // "Project" cell is blank to avoid showing the name twice.
  // Desktop columns: Project / Brand / Year. Category moved to the
  // preview caption. In Gen view there's no brand, so that cell is blank.
  // Desktop columns: Brand / Year. The project's own name is in the
  // preview caption, so a row only needs to say whose work it is.
  // The row's name. In edit mode it's typed into in place: it is the
  // project's `client` field (what the row has always shown), queued in
  // pendingChanges and committed by the edit toolbar's Save All.
  const nameCell = (project: typeof projects[0], className: string) =>
    editMode ? (
      // Only the text itself is editable; the rest of the row still opens
      // the project, so its page can be edited too.
      <span className={className}>
        <span onClick={e => e.stopPropagation()}>
          {/* Real casing while editing: the list's uppercase is CSS, and
              the browser reads styled text back in caps, so a click alone
              would have saved "Nike" as "NIKE". */}
          <EditableText slug={project.slug} field="client" defaultValue={rowName(project)} style={{ textTransform: 'none' }} />
        </span>
      </span>
    ) : (
      <span className={className}>{rowName(project)}</span>
    )

  // Plain functions, not components: a component declared in render is a
  // new type every render, which would remount the editable name (and
  // drop the cursor) on every keystroke.
  const rowDesktop = (project: typeof projects[0]) => (
    <>
      {nameCell(project, 'hidden md:block font-black text-[17px] uppercase tracking-[0.02em] leading-[0.98]')}
      <span className="hidden md:block text-[11px] uppercase tracking-[0.08em] font-bold leading-[0.98] truncate opacity-50">
        {formatTags(project.tags)}
      </span>
      <span className="hidden md:block text-right text-[17px] font-black leading-[0.98]">
        {project.year}
      </span>
    </>
  )

  const rowMobile = (project: typeof projects[0]) => (
    <div className="md:hidden flex items-baseline justify-between">
      {nameCell(project, 'font-black text-[14px] uppercase tracking-[0.02em]')}
      <span className="text-[14px] font-black">{project.year}</span>
    </div>
  )

  return (
    <>
      {/* Outside PageTransition on purpose: the loader is a fixed
          full-screen overlay, and PageTransition animates a transform,
          which makes it the containing block for anything fixed inside
          it. See the note on the home page. */}
      <PageLoader show={showLoader} onComplete={handleLoaderComplete} />
    <PageTransition>
      {/* Full-page theme wrapper — controls nav + page colors. Flex column
          so the footer (which is the last child of <main>) sits at the
          viewport bottom even when the project list is short. */}
      <div
        className={dark ? 'archive-theme-dark' : 'archive-theme-light'}
        style={{
          background: bg,
          color: fg,
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >

        <main className="pt-28 md:pt-24 pb-0" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>

          <div className="md:grid md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] md:gap-10 md:pl-10">
          {/* Left half: sticky preview of the hovered row (desktop only). */}
          <aside className="hidden md:block">
            <div className="sticky top-24 h-[calc(100vh-6rem)] flex items-center justify-center pb-6">
              <div style={{ width: editMode ? 'min(100%, calc(100vh - 26rem))' : undefined }}>
                <IndexPreview project={activeProject} fg60={fg60} card={previewCard} compact={editMode} />
                {editMode && activeProject && (
                  <PreviewEditor
                    key={activeProject.slug}
                    project={activeProject}
                    fg60={fg60}
                    editHref={activeProject.featured ? projectHref(activeProject, allProjects) : null}
                  />
                )}
              </div>
            </div>
          </aside>

          {/* Right half: the list. */}
          <div className="min-w-0">
          {/* Subtle stats in square brackets — split left/right. Gen view
              gets a small label + an escape hatch back to the full index. */}
          <div className="flex justify-between items-baseline px-6 md:px-10 pb-2">
            <span className="text-[10px] tracking-[0.15em] uppercase" style={{ color: fg60 }}>
              {isGenView ? (
                <>
                  [generative · {featured.length} projects] <a href="/indexx" className="ml-2 hover:opacity-100 transition-opacity" style={{ opacity: 0.6 }}>← all projects</a>
                </>
              ) : (
                `[${allProjects.length} projects]`
              )}
            </span>
            <span className="flex items-center gap-4">
              {!isGenView && (
                <span className="text-[10px] tracking-[0.15em] uppercase" style={{ color: fg60 }}>
                  [{uniqueClients} clients]
                </span>
              )}
              <button
                onClick={() => setFiltersOpen(true)}
                className="relative -my-2 p-1 hover:opacity-70 transition-opacity"
                aria-label="Filter and sort"
                title="Filter and sort"
              >
                <FilterIcon />
                {(sort !== 'featured' || category !== 'all' || showArchive !== 'show') && (
                  <span className="absolute top-0 right-0 w-1.5 h-1.5 rounded-full" style={{ background: fg }} />
                )}
              </button>
            </span>
          </div>
          {featured.length + archive.length === 0 && (
            <div className="px-6 md:px-10 py-6 text-[17px] font-black uppercase" style={{ color: fg60 }}>
              Nothing in {category}.{' '}
              <button className="underline" onClick={() => setCategory('all')}>Show all</button>
            </div>
          )}

          {/* Table header — in Gen view the "Client" cell becomes "Project"
              (since these projects have no client) and the secondary
              "Project" cell is left blank. Sort buttons stay live for the
              non-Gen archive list and are no-op in Gen view. */}
          <div
            className="hidden md:grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_3.5rem] gap-4 px-6 md:px-10 py-2 text-[10px] tracking-[0.2em] uppercase"
            style={{ color: fg60 }}
          >
            <button
              onClick={() => setSort('brand')}
              className="text-left uppercase hover:opacity-80 transition-opacity"
            >
              Project{sort === 'brand' ? ' (A-Z)' : ''}
            </button>
            <span>Category</span>
            <button
              onClick={() => setSort(sort === 'newest' ? 'oldest' : 'newest')}
              className="text-right uppercase whitespace-nowrap hover:opacity-80 transition-opacity"
            >
              Year{sort === 'newest' ? ' ↓' : sort === 'oldest' ? ' ↑' : ''}
            </button>
          </div>

          {/* Mobile header */}
          <div
            className="md:hidden px-6 py-2 text-[10px] tracking-[0.2em] uppercase flex justify-between"
            style={{ color: fg60 }}
          >
            {isGenView ? (
              <span>Project</span>
            ) : (
              <button onClick={() => setSort('brand')} className="hover:opacity-80">
                Project{sort === 'brand' ? ' (A-Z)' : ''}
              </button>
            )}
            {isGenView ? (
              <span>Year</span>
            ) : (
              <button onClick={() => setSort(sort === 'newest' ? 'oldest' : 'newest')} className="hover:opacity-80">
                Year{sort === 'newest' ? ' ↓' : sort === 'oldest' ? ' ↑' : ''}
              </button>
            )}
          </div>

          {/* Featured rows */}
          {featured.map((project, i) => {
            const color = hoverColors[i % hoverColors.length]
            const isHovered = hoveredRow === `f-${project.slug}`
            return (
              <div
                key={project.slug}
                onClick={() => handleFeaturedClick(projectHref(project, allProjects))}
                className="archive-row block md:grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_3.5rem] gap-x-4 px-6 md:px-10 py-0 cursor-pointer items-baseline"
                style={{
                  color: isHovered ? color : undefined,
                  // Asymmetric transition — instant snap when the cursor
                  // ENTERS the row, then a slow 1s ease-out when it leaves.
                  // The transition property is set at the same time as the
                  // new background, so the browser uses the new duration to
                  // animate towards the new value. Combined with the fact
                  // that each row's isHovered is independent, moving the
                  // cursor across rows leaves a trail of fading highlights.
                  transition: isHovered
                    ? 'color 0.08s ease-out'
                    : 'color 0.6s ease-out',
                }}
                onMouseEnter={() => { setHoveredRow(`f-${project.slug}`); setActiveSlug(project.slug) }}
                onMouseLeave={() => setHoveredRow(null)}
              >
                {rowDesktop(project)}
                {rowMobile(project)}
              </div>
            )
          })}

          {/* Divider with gap — hidden in Gen view since there's no archive
              section below it. */}
          {!isGenView && featured.length > 0 && archive.length > 0 && (
            <div className="px-6 md:px-10 py-2">
              <div style={{ borderTop: `1px solid ${borderThick}` }} />
            </div>
          )}

          {/* Archive rows — not clickable (non-featured). Empty in Gen view
              so the AnimatePresence renders nothing. */}
          <AnimatePresence mode="popLayout">
            {archive.map((project) => {
              const isHovered = hoveredRow === `a-${project.slug}`
              return (
              <motion.div
                key={project.slug}
                layout
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
              >
                <div
                  className="archive-row block md:grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_3.5rem] gap-x-4 px-6 md:px-10 py-0 items-baseline"
                  style={{
                    opacity: isHovered ? 1 : 0.55,
                    cursor: 'default',
                    transition: isHovered ? 'opacity 0.08s ease-out' : 'opacity 0.6s ease-out',
                  }}
                  onMouseEnter={() => { setHoveredRow(`a-${project.slug}`); setActiveSlug(project.slug) }}
                  onMouseLeave={() => setHoveredRow(null)}
                >
                  {rowDesktop(project)}
                  {rowMobile(project)}
                </div>
              </motion.div>
              )
            })}
          </AnimatePresence>

          {/* Employment rows — compact. Hidden in Gen view (irrelevant to
              the generative-films-only index). */}
          <div className="mt-5" style={{ display: isGenView ? 'none' : undefined }}>
            {employmentData.map((job, empIdx) => {
              const isHovered = hoveredRow === `emp-${job.company}`
              const hoverColor = hoverColors[empIdx % hoverColors.length]
              return (
                <div
                  key={job.company}
                  className="block md:grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_auto] gap-x-4 px-6 md:px-10 py-0 items-baseline"
                  style={{
                    color: isHovered ? hoverColor : undefined,
                    transition: isHovered ? 'color 0.08s ease-out' : 'color 0.6s ease-out',
                  }}
                  onMouseEnter={() => setHoveredRow(`emp-${job.company}`)}
                  onMouseLeave={() => setHoveredRow(null)}
                >
                  {job.link ? (
                    <a href={job.link} target="_blank" rel="noopener noreferrer" className="hidden md:block font-bold text-[11px] uppercase tracking-[0.02em] leading-[1.1] hover:underline">{job.company}</a>
                  ) : (
                    <span className="hidden md:block font-bold text-[11px] uppercase tracking-[0.02em] leading-[1.1]">{job.company}</span>
                  )}
                  <span className="hidden md:block text-[11px] uppercase tracking-[0.02em] font-bold leading-[1.1]" style={{ opacity: 0.5 }}>{job.role}</span>
                  <span className="hidden md:block text-right text-[11px] font-bold leading-[1.1] whitespace-nowrap" style={{ opacity: 0.4 }}>{job.year}</span>
                  <div className="md:hidden">
                    <div className="flex items-baseline justify-between">
                      {job.link ? (
                      <a href={job.link} target="_blank" rel="noopener noreferrer" className="font-bold text-[10px] uppercase hover:underline">{job.company}</a>
                    ) : (
                      <span className="font-bold text-[10px] uppercase">{job.company}</span>
                    )}
                      <span className="text-[10px] font-bold" style={{ opacity: 0.4 }}>{job.year}</span>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          </div>
          </div>

          {/* Footer — inline marginTop: auto pushes it to the viewport
              bottom when the project list is shorter than one screen
              (typical for the Gen view). Inline because .glass-footer
              has a shorthand `margin: 0 8px 8px 8px` rule that would
              otherwise override mt-auto. */}
          <footer
            className="px-6 md:px-10 py-5 glass-footer"
            style={{ marginTop: 'auto' }}
          >
            <div className="flex items-center justify-between gap-4">
              <div className="flex gap-3 flex-shrink-0">
                <button onClick={() => setShowEmail(true)} className="w-14 h-14 rounded-full flex items-center justify-center text-[8px] uppercase tracking-[0.1em] font-bold hover:scale-105 transition-transform" style={{ border: `1.5px solid ${borderThick}` }} aria-label="Email" title="Email"><MailIcon /></button>
                <a href="https://instagram.com/jordanscarter" target="_blank" rel="noopener noreferrer" className="w-14 h-14 rounded-full flex items-center justify-center text-[8px] uppercase tracking-[0.1em] font-bold hover:scale-105 transition-transform" style={{ border: `1.5px solid ${borderThick}` }} aria-label="Instagram" title="Instagram"><InstagramIcon /></a>
              </div>
              <FooterBlurb pageId="archive" className="hidden md:block text-[9px] leading-[1.5] tracking-[0.04em] uppercase max-w-2xl text-center" style={{ color: fg60 }} />
              <div className="flex gap-3 flex-shrink-0">
                <button onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="w-14 h-14 rounded-full flex items-center justify-center text-[16px] hover:scale-105 transition-transform" style={{ border: `1.5px solid ${borderThick}` }} aria-label="Back to top">↑</button>
                <button onClick={() => setShowAdmin(true)} className="w-14 h-14 rounded-full flex items-center justify-center text-[8px] uppercase tracking-[0.1em] font-bold hover:scale-105 transition-transform" style={{ border: `1.5px solid ${borderThick}` }} aria-label="© 2026"><CopyrightIcon /></button>
              </div>
            </div>
          </footer>
        </main>
      </div>
      {/* Filter panel — the page stays visible, faded, behind it. Picks
          apply live; click anywhere off the options, ✕ or Esc to close. */}
      <AnimatePresence>
        {filtersOpen && (
          <motion.div
            key="index-filters"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-[60] overflow-y-auto"
            style={{ background: dark ? 'rgba(0,0,0,0.93)' : 'rgba(255,255,255,0.93)', color: fg }}
            onClick={() => setFiltersOpen(false)}
          >
            <div className="pt-32 pb-16 px-6 md:px-10">
              <div
                className="grid grid-cols-1 md:grid-cols-3 gap-10 max-w-4xl"
                onClick={e => e.stopPropagation()}
              >
                <FilterGroup<SortKey>
                  color={hoverColors[0]}
                  fg60={fg60}
                  title="Sort by"
                  value={sort}
                  onPick={setSort}
                  options={[
                    { value: 'featured', label: 'Featured' },
                    { value: 'newest', label: 'Newest' },
                    { value: 'oldest', label: 'Oldest' },
                    { value: 'brand', label: 'A–Z' },
                  ]}
                />
                <FilterGroup<string>
                  color={hoverColors[2]}
                  fg60={fg60}
                  title="Category"
                  value={category}
                  onPick={setCategory}
                  options={[
                    { value: 'all', label: 'All', count: source.length },
                    ...categories.map(c => ({
                      value: c, label: c,
                      count: source.filter(p => ((p.tags || []) as string[]).includes(c)).length,
                    })),
                  ]}
                />
                {!isGenView && (
                  <FilterGroup<'show' | 'hide'>
                    color={hoverColors[4]}
                    fg60={fg60}
                    title="Archive"
                    value={showArchive}
                    onPick={setShowArchive}
                    options={[
                      { value: 'show', label: 'Show' },
                      { value: 'hide', label: 'Hide' },
                    ]}
                  />
                )}
              </div>
            </div>
            <button
              onClick={() => setFiltersOpen(false)}
              className="fixed top-[118px] right-6 md:right-10 text-[10px] tracking-[0.15em] uppercase hover:opacity-100 transition-opacity"
              style={{ color: fg60 }}
              aria-label="Close filters"
            >
              [close]
            </button>
            {(sort !== 'featured' || category !== 'all' || showArchive !== 'show') && (
              <button
                onClick={e => { e.stopPropagation(); setSort('featured'); setCategory('all'); setShowArchive('show') }}
                className="fixed top-[118px] right-24 md:right-28 text-[10px] tracking-[0.15em] uppercase hover:opacity-100 transition-opacity"
                style={{ color: fg60 }}
              >
                [reset]
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      <EmailPopup show={showEmail} onClose={() => setShowEmail(false)} />
      <AdminPortal show={showAdmin} onClose={() => setShowAdmin(false)} />
    </PageTransition>
    </>
  )
}
