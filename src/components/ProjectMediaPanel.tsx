'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { upload } from '@vercel/blob/client'
import { downloadAssetsZip } from '@/lib/downloadZip'
import { prepareForUpload, type VideoQuality } from '@/lib/convertVideo'
import { mirrorToMisc } from '@/lib/miscMirror'
import MediaLibraryPicker, { sectionOf, MEDIA_EXT, formatSize, formatDate } from './MediaLibraryPicker'

/**
 * In-page media manager for a single featured project.
 *
 * Opens as a right-side drawer on the project page when in edit mode. Lists
 * every media item the admin has uploaded for this project — full filename,
 * size and date added — with:
 *   - drag handle to reorder
 *   - Hide / Show to tick an item off/on the page (the slot keeps its
 *     layout and the file stays in the folder; see `hidden` on the type)
 *   - "Replace" to upload a new file in place, ⌕ to swap from the library
 *   - delete (✕) — removes the ROW only; the file then shows under
 *     "In this project's folder, not on the page", where + Place returns it
 *   - "Add" buttons at the end to extend the list (uploads can land
 *     hidden via the "Visible on page" tick)
 *
 * Every mutation persists immediately to /api/projects via the `update`
 * action (no batched save). Local state mirrors the saved list so the page
 * reflects changes instantly.
 *
 * Files are uploaded direct-to-Blob via /api/upload-token (the browser PUTs
 * straight to Vercel Blob, sidestepping the 4.5MB Vercel-Hobby payload cap).
 */

export type ProjectMediaItem = {
  name?: string
  path?: string
  aspect?: string
  // Items sharing the same `rowId` render in one row on the project page
  // (side-by-side, equal-width via flex). Set by the "Group as row" action.
  rowId?: string
  // Width as a % of the available column width. Default 100. Lets the user
  // make smaller media blocks (e.g. a centered 50% video) without grouping
  // them into a row.
  widthPct?: number
  // CSS object-position for the cropped media. Default 'center center'. Use
  // this to control which part of the image shows when the frame's aspect
  // ratio differs from the source's. Stored as a CSS string.
  objectPos?: string
  // Play forwards, then backwards, instead of cutting back to frame 0.
  // Opt-in per video: it suits a slow orbit or a build-up, and ruins
  // anything with a deliberate hard cut on the loop point.
  bounce?: boolean
  // Ticked OFF the page: the item keeps its slot — order, aspect, width,
  // row grouping, crop — and its file stays in the project folder, it
  // just doesn't render on the public page. Because the item stays in
  // the saved list, the file stays "referenced" and the Storage
  // manager's orphan sweep can never mistake it for garbage.
  hidden?: boolean
}

// What /api/storage-list returns per blob — used here to show each file's
// size + date added, and to surface folder files that aren't on the page.
type StorageMeta = {
  pathname: string
  url: string
  size: number
  uploadedAt?: string
  referenced?: boolean
}

// Common aspect ratios offered in the per-item dropdown. The `value` is what
// gets stored (a CSS aspect-ratio string); the `label` is what the user sees.
const ASPECT_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '16/9',  label: '16:9  · Landscape' },
  { value: '21/9',  label: '21:9  · Cinematic' },
  { value: '1/1',   label: '1:1   · Square' },
  { value: '4/5',   label: '4:5   · Portrait (IG)' },
  { value: '9/16',  label: '9:16  · Vertical' },
  { value: '4/3',   label: '4:3   · Classic' },
  { value: '3/4',   label: '3:4   · Tall' },
  { value: '16/10', label: '16:10 · Wide' },
]

// Width-as-percent options. 100 = full column (default).
const WIDTH_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 100, label: '100%' },
  { value: 75,  label: '75%' },
  { value: 50,  label: '50%' },
  { value: 33,  label: '33%' },
]

// 3×3 anchor grid → CSS object-position string. Visual picker in the drawer
// lets the user click a cell to pin which part of the image stays visible
// when the source ratio doesn't match the frame.
const ANCHOR_GRID: Array<{ value: string; label: string }> = [
  { value: 'left top',     label: '↖' },
  { value: 'center top',   label: '↑' },
  { value: 'right top',    label: '↗' },
  { value: 'left center',  label: '←' },
  { value: 'center center', label: '·' },
  { value: 'right center', label: '→' },
  { value: 'left bottom',  label: '↙' },
  { value: 'center bottom', label: '↓' },
  { value: 'right bottom', label: '↘' },
]

type Props = {
  slug: string
  client: string
  open: boolean
  onClose: () => void
  media: ProjectMediaItem[]
  onChange: (next: ProjectMediaItem[]) => void
  /**
   * When set, every successful Add (not Replace) on this drawer is also
   * mirrored into the Misc gallery. The user is prompted once per batch for
   * comma-separated tags; the project's client name is used as the Misc
   * title. Pass this from the project page only when the project is
   * featured.
   */
  mirror?: { client: string; year?: number | string; gen?: boolean }
}

function slugify(s: string, max = 50): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max) || 'file'
}

function isVideo(path: string | undefined): boolean {
  return !!path && /\.(mp4|webm|mov)$/i.test(path)
}

export default function ProjectMediaPanel({ slug, client, open, onClose, media, onChange, mirror }: Props) {
  const fileRef = useRef<HTMLInputElement>(null)
  const replaceFileRef = useRef<HTMLInputElement>(null)
  const [replacingIdx, setReplacingIdx] = useState<number | null>(null)
  const [uploading, setUploading] = useState(false)
  const [uploadingIdx, setUploadingIdx] = useState<number | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [dragSrc, setDragSrc] = useState<number | null>(null)
  const [dragOver, setDragOver] = useState<number | null>(null)
  // Multi-select for grouping items into rows
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [lastSelectedIdx, setLastSelectedIdx] = useState<number | null>(null)
  // Mirror controls — user can toggle this independently of whether the
  // project is featured. Default ON if the parent passed a mirror prop
  // (i.e. the project IS featured), default OFF otherwise. Whatever the
  // checkbox says at the time of upload is what runs.
  const [mirrorOn, setMirrorOn] = useState<boolean>(!!mirror)
  // Misc has two sides, so the mirror picks one: Generative (left) or
  // 3D & Motion (right). Defaults to the project's own side.
  const [mirrorSide, setMirrorSide] = useState<'3d' | 'gen'>(mirror?.gen ? 'gen' : '3d')
  // Library picker — opens a left-side drawer of every existing Blob so the
  // user can reuse media without re-uploading (e.g. surface a home video in
  // a new project).
  const [libraryOpen, setLibraryOpen] = useState(false)
  // Item whose FILE is being swapped from the library (the ⌕ button next
  // to Replace): same drawer in single-select mode, and the pick swaps
  // `path`/`name` only — layout (aspect, width, row, bounce, crop focus)
  // stays with the slot.
  const [replaceLibIdx, setReplaceLibIdx] = useState<number | null>(null)
  // How MP4 videos upload (add AND per-item replace): compressed to WebM
  // at one of two tiers, or passed through untouched. 'original' exists
  // because compression visibly stepped/banded smooth gradients on some
  // clips — the file is bigger but exactly what was exported. Non-MP4
  // files are never touched either way.
  const [videoQuality, setVideoQuality] = useState<VideoQuality | 'original'>('standard')
  // Whether new uploads land visible on the page (default) or ticked off
  // — in the folder and in this list, but hidden until shown. This is how
  // media gets into a project's folder without being in the project.
  const [placeVisible, setPlaceVisible] = useState(true)

  // ── file metadata + folder contents ───────────────────────────────
  // One storage-list fetch per open enriches every row with its size and
  // the date it was added, and surfaces files sitting in this project's
  // Blob folder that no slot points at (replaced-away files, stray
  // uploads) so they can be placed back without re-uploading.
  const [storageItems, setStorageItems] = useState<StorageMeta[]>([])
  const loadStorage = useCallback(() => {
    fetch('/api/storage-list')
      .then(r => r.json())
      .then(data => {
        const all = (data.items || []) as StorageMeta[]
        setStorageItems(all.filter(it => MEDIA_EXT.test(it.pathname)))
      })
      .catch(() => {})
  }, [])
  useEffect(() => {
    if (open) loadStorage()
  }, [open, loadStorage])

  // Which file stands for this project in the index page's preview
  // square. Empty means automatic (hero, else thumbnail, else the first
  // visible item). Stored on the project as `indexPreview`.
  const [indexPreview, setIndexPreview] = useState<string>('')
  useEffect(() => {
    if (!open) return
    fetch('/api/projects', { cache: 'no-store' })
      .then(r => r.json())
      .then(data => {
        const proj = ((data.projects || []) as Array<{ slug?: string; indexPreview?: string }>)
          .find(p => p.slug === slug)
        setIndexPreview(proj?.indexPreview || '')
      })
      .catch(() => {})
  }, [open, slug])

  const saveIndexPreview = async (path: string) => {
    const prev = indexPreview
    setIndexPreview(path)
    setStatus('⟳ Saving…')
    try {
      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'update', slug, project: { slug, indexPreview: path } }),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      setStatus(path === 'none' ? '✓ Index preview off' : path ? '✓ Index preview set' : '✓ Index preview back to automatic')
      setTimeout(() => setStatus(null), 1600)
    } catch (err) {
      setIndexPreview(prev)
      setStatus(`✗ Save failed: ${err instanceof Error ? err.message : String(err)}`)
      setTimeout(() => setStatus(null), 4000)
    }
  }

  const metaByUrl = useMemo(() => {
    const map = new Map<string, StorageMeta>()
    for (const it of storageItems) map.set(it.url, it)
    return map
  }, [storageItems])

  // Files in media/projects/<slug>/ that aren't on the page in any slot.
  const folderLeftovers = useMemo(() => {
    const placed = new Set(media.map(m => m.path).filter(Boolean))
    return storageItems
      .filter(it => sectionOf(it.pathname) === `projects/${slug}` && !placed.has(it.url))
      .sort((a, b) => (b.uploadedAt || '').localeCompare(a.uploadedAt || ''))
  }, [storageItems, media, slug])

  // Everything that belongs to this project: every file in its Blob
  // folder, plus anything on the page that lives elsewhere (a home video
  // picked from the library). `onPage` drives the tick.
  const projectFiles = useMemo(() => {
    const placed = new Set(media.map(m => m.path).filter(Boolean) as string[])
    const out: Array<{ url: string; name: string; size: number; uploadedAt?: string; onPage: boolean; from?: string }> = []
    const seen = new Set<string>()
    for (const it of storageItems) {
      if (sectionOf(it.pathname) !== `projects/${slug}`) continue
      seen.add(it.url)
      out.push({ url: it.url, name: it.pathname.split('/').pop() || it.pathname, size: it.size, uploadedAt: it.uploadedAt, onPage: placed.has(it.url) })
    }
    for (const m of media) {
      if (!m.path || seen.has(m.path)) continue
      seen.add(m.path)
      const meta = metaByUrl.get(m.path)
      out.push({
        url: m.path,
        name: m.name || m.path.split('/').pop() || m.path,
        size: meta?.size ?? 0,
        uploadedAt: meta?.uploadedAt,
        onPage: true,
        from: meta ? sectionOf(meta.pathname) : (m.path.startsWith('/assets/') ? 'repo' : 'elsewhere'),
      })
    }
    return out.sort((a, b) => (b.uploadedAt || '').localeCompare(a.uploadedAt || ''))
  }, [storageItems, media, slug, metaByUrl])

  // Delete a file from the whole site: ask the server where it's used,
  // confirm with that list, then the server strips every reference and
  // only then removes the file. Vercel Blob has no trash.
  const [deletingUrl, setDeletingUrl] = useState<string | null>(null)
  const deleteFromSite = async (url: string, name: string) => {
    if (!/^https?:\/\//.test(url)) {
      setStatus('✗ That file is committed in the repo, not uploaded — it can\'t be deleted here')
      setTimeout(() => setStatus(null), 4000)
      return
    }
    setDeletingUrl(url)
    try {
      const u = await fetch('/api/media-manage', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'usage', url }),
      }).then(r => r.json())
      const places: string[] = Array.from(new Set((u.usedIn || []) as string[]))
      const ok = window.confirm(
        `Delete "${name}" from the site?\n\n` +
        (places.length
          ? `It will be removed from:\n${places.map(p => `  • ${p}`).join('\n')}\n\n`
          : 'Nothing on the site uses it.\n\n') +
        'The file is deleted permanently. This can\'t be undone.',
      )
      if (!ok) { setDeletingUrl(null); return }
      setStatus('⟳ Deleting…')
      const res = await fetch('/api/media-manage', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete', url }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`)
      if (indexPreview === url) setIndexPreview('')
      setStorageItems(prev => prev.filter(it => it.url !== url))
      await refreshAfterManage()
      setStatus(`✓ Deleted ${name}`)
      setTimeout(() => setStatus(null), 2400)
    } catch (err) {
      setStatus(`✗ Delete failed: ${err instanceof Error ? err.message : String(err)}`)
      setTimeout(() => setStatus(null), 6000)
    }
    setDeletingUrl(null)
  }

  const hiddenCount = useMemo(() => media.filter(m => m.hidden).length, [media])

  // After a rename/move in the library drawer, the server has rewritten
  // the project document — pull the fresh copy so this list doesn't keep
  // dead URLs, and re-list storage for the new pathnames.
  const refreshAfterManage = useCallback(async () => {
    try {
      const res = await fetch('/api/projects', { cache: 'no-store' })
      const data = await res.json()
      const proj = ((data.projects || []) as Array<{ slug?: string; media?: ProjectMediaItem[] }>)
        .find(p => p.slug === slug)
      if (proj && Array.isArray(proj.media)) onChange(proj.media)
    } catch { /* the next open refetches anyway */ }
    loadStorage()
  }, [slug, onChange, loadStorage])

  // Stable short id for a new row group
  const makeRowId = () => `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

  const toggleSelected = (idx: number, shiftKey = false) => {
    setSelected(prev => {
      const next = new Set(prev)
      if (shiftKey && lastSelectedIdx !== null && lastSelectedIdx !== idx) {
        const [lo, hi] = lastSelectedIdx < idx ? [lastSelectedIdx, idx] : [idx, lastSelectedIdx]
        const adding = prev.has(lastSelectedIdx)
        for (let i = lo; i <= hi; i++) {
          if (adding) next.add(i)
          else next.delete(i)
        }
      } else {
        if (next.has(idx)) next.delete(idx)
        else next.add(idx)
      }
      return next
    })
    setLastSelectedIdx(idx)
  }
  const clearSelected = () => { setSelected(new Set()); setLastSelectedIdx(null) }
  const selectAll = () => { setSelected(new Set(media.map((_, i) => i))); setLastSelectedIdx(null) }
  const allSelected = media.length > 0 && selected.size === media.length

  // Group the currently-selected items into one row. The selected items are
  // pulled out, given a shared rowId, then reinserted as a contiguous block
  // at the position of the first selected item — so visually they collapse
  // together immediately and the page renders them as one row.
  const groupSelectedAsRow = async () => {
    if (selected.size < 2) return
    const indices = Array.from(selected).sort((a, b) => a - b)
    const rowId = makeRowId()
    const movingSet = new Set(indices)
    const movedItems = indices.map(i => ({ ...media[i], rowId }))
    const remaining = media.filter((_, i) => !movingSet.has(i))
    const insertAt = Math.max(0, Math.min(remaining.length, indices[0]))
    const next = [
      ...remaining.slice(0, insertAt),
      ...movedItems,
      ...remaining.slice(insertAt),
    ]
    await persist(next)
    setSelected(new Set(movedItems.map((_, i) => insertAt + i)))
    setLastSelectedIdx(insertAt + movedItems.length - 1)
  }

  // Strip rowId from all selected items — they go back to one-per-row.
  const ungroupSelected = async () => {
    if (selected.size === 0) return
    const next = media.map((m, i) => selected.has(i) ? { ...m, rowId: undefined } : m)
    await persist(next)
  }

  // Does the current selection contain any grouped items? Drives whether
  // the Ungroup button is enabled.
  const selectionHasGrouped = Array.from(selected).some(i => !!media[i]?.rowId)

  // Bulk download — zips either the selected items or every item in the
  // panel (when nothing is selected). Pulls the actual source files from
  // their public URLs, no watermarking.
  const [downloading, setDownloading] = useState(false)
  const [downloadProgress, setDownloadProgress] = useState<{ done: number; total: number } | null>(null)
  const runDownload = async (mode: 'selected' | 'all') => {
    if (downloading) return
    const targets = mode === 'selected'
      ? media.filter((_, i) => selected.has(i))
      : media
    const filesWithPath = targets.filter(m => !!m.path)
    if (filesWithPath.length === 0) return
    setDownloading(true)
    setDownloadProgress({ done: 0, total: filesWithPath.length })
    try {
      await downloadAssetsZip(
        filesWithPath.map((m, i) => ({
          name: m.name || m.path!.split('/').pop() || `file_${i + 1}`,
          url: m.path!,
        })),
        `${slug}_${mode === 'selected' ? 'selected' : 'all'}_${filesWithPath.length}files`,
        (done, total) => setDownloadProgress({ done, total }),
      )
    } catch (err) {
      console.error('Project media download failed:', err)
    } finally {
      setDownloading(false)
      setDownloadProgress(null)
    }
  }

  // Persist a media update to the server, then mirror locally. Every call
  // surfaces a visible status pill so the user can see the auto-save
  // happen — previously success was silent, which made changes like
  // aspect ratio look like they hadn't taken (the dropdown updates
  // optimistically, but with no save feedback it felt like the choice
  // never committed).
  const persist = async (next: ProjectMediaItem[]) => {
    onChange(next)
    setStatus('⟳ Saving…')
    try {
      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update',
          slug,
          project: { slug, media: next },
        }),
      })
      // fetch() only rejects on network failure — a 500 from the server
      // resolves normally. Surface non-2xx responses so a Blob-token
      // error doesn't look like a successful save.
      if (!res.ok) {
        let detail = `HTTP ${res.status}`
        try { detail += ': ' + (await res.text()).slice(0, 200) } catch {}
        throw new Error(detail)
      }
      setStatus('✓ Saved')
      setTimeout(() => setStatus(null), 1600)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error('Project media save failed:', err)
      setStatus(`✗ Save failed: ${msg}`)
      setTimeout(() => setStatus(null), 4000)
    }
  }

  const uploadFile = async (file: File): Promise<ProjectMediaItem | null> => {
    // MP4s honor the drawer's quality select — compressed to WebM or kept
    // untouched ('original'). No-op for non-MP4 files.
    const ready = await prepareForUpload(file, (msg) => setStatus(msg), { video: videoQuality })
    if (ready.size === 0) {
      const m = `✗ ${ready.name} is empty (0 bytes) — skipped`
      console.error(m)
      setStatus(m)
      return null
    }
    const extMatch = ready.name.match(/\.[^.]+$/)
    const ext = extMatch ? extMatch[0].toLowerCase() : ''
    const pathname = `media/projects/${slug}/${slugify(client || ready.name.replace(/\.[^.]+$/, ''))}-${Date.now().toString(36)}${ext}`
    setStatus(`Uploading ${ready.name} (${Math.round(ready.size / 1024 / 1024)} MB)…`)
    try {
      const blob = await upload(pathname, ready, {
        access: 'public',
        handleUploadUrl: '/api/upload-token',
      })
      // The fresh file won't be in the storage-list snapshot we loaded on
      // open — register it locally so its size/date show straight away.
      setStorageItems(prev => [
        ...prev,
        { pathname: blob.pathname, url: blob.url, size: ready.size, uploadedAt: new Date().toISOString(), referenced: true },
      ])
      return {
        name: blob.pathname.split('/').pop() || pathname.split('/').pop() || ready.name,
        path: blob.url,
      }
    } catch (err) {
      // Surface the error so we can see WHY an upload failed instead of just
      // silently dropping the file. The previous behaviour ate every upload
      // error and only logged to console — the user would see "✓ Added 0"
      // with no clue what broke.
      const msg = err instanceof Error ? err.message : String(err)
      console.error('Project media upload failed:', err)
      setStatus(`✗ Upload failed for ${ready.name}: ${msg}`)
      return null
    }
  }

  const handleAdd = async (files: FileList | null) => {
    if (!files?.length) return
    // Mirror state is the in-drawer checkbox + tag input. No more native
    // prompt() — the user can see the mirror config the whole time and
    // toggle per batch without a dialog.
    const mirrorTags = mirrorOn
      ? (mirrorSide === 'gen' ? ['Generative'] : ['3D', 'Motion'])
      : null
    setUploading(true)
    setStatus(null)
    const next = [...media]
    let count = 0
    let mirrored = 0
    const total = Array.from(files).length
    const mirrorTitle = mirror?.client || client
    const mirrorYear = String(mirror?.year ?? new Date().getFullYear())
    for (const file of Array.from(files)) {
      const item = await uploadFile(file)
      if (item) {
        // "Visible on page" unticked → the upload joins the list ticked
        // off: in the folder, manageable here, invisible on the page.
        next.push(placeVisible ? item : { ...item, hidden: true })
        count++
        // Mirror to Misc — same Blob URL, project name as title.
        if (mirrorOn && mirrorTags && item.path) {
          const isVideoFile = /\.(mp4|webm|mov|m4v)$/i.test(item.path) || /\.(mp4|webm|mov|m4v)$/i.test(item.name || '')
          const ok = await mirrorToMisc({
            src: item.path,
            title: mirrorTitle,
            year: mirrorYear,
            medium: mirrorTags.length > 0 ? mirrorTags : ['3D'],
            type: isVideoFile ? 'video' : 'image',
            fileName: item.name,
          })
          if (ok) mirrored++
        }
      }
      // Persist incrementally so a network blip mid-batch doesn't lose work.
      await persist([...next])
    }
    setUploading(false)
    if (count > 0) {
      const mirrorNote = mirrorOn ? ` · mirrored ${mirrored}/${count} to /misc` : ''
      const hiddenNote = placeVisible ? '' : ' (hidden — press Show to place)'
      setStatus(`✓ Added ${count}${count < total ? ` (${total - count} failed)` : ''}${hiddenNote}${mirrorNote}`)
      setTimeout(() => setStatus(null), 2400)
    }
  }

  // Removing or replacing an item NEVER deletes the underlying Blob file.
  // One file can be referenced from several places at once (the library
  // picker shares URLs into the home rotation and other projects, and the
  // Misc mirror shares project uploads into the gallery), and the old
  // "free the Blob when its row goes" logic deleted files other pages were
  // still showing — that's how the Softboys hero and a Xuoxe piece vanished
  // in Nov 2026. Unused files are reclaimed deliberately in the admin
  // Storage manager, which cross-checks references before deleting.

  const handleReplace = async (idx: number, file: File) => {
    setUploadingIdx(idx)
    setStatus(null)
    const item = await uploadFile(file)
    if (item) {
      // Swap the file, keep the slot: aspect, width, row grouping, bounce
      // and crop focus describe the layout box, not the file, so a
      // replacement drops into place instead of resetting its styling.
      const next = media.map((m, i) => i === idx ? { ...m, name: item.name, path: item.path } : m)
      await persist(next)
      setStatus('✓ Replaced')
    } else {
      setStatus('✗ Replace failed')
    }
    setUploadingIdx(null)
    setReplacingIdx(null)
    setTimeout(() => setStatus(null), 1800)
  }

  // Replace an item's file with one picked from the library — no upload,
  // the slot just points at an existing Blob URL. Same slot-keeps-layout
  // rule as the upload replace above.
  const handleLibraryReplace = async (idx: number, picks: { name: string; url: string }[]) => {
    if (!picks.length) return
    const next = media.map((m, i) => i === idx ? { ...m, name: picks[0].name, path: picks[0].url } : m)
    await persist(next)
    setStatus('✓ Replaced from library')
    setTimeout(() => setStatus(null), 1800)
  }

  const handleDelete = async (idx: number) => {
    const next = media.filter((_, i) => i !== idx)
    await persist(next)
  }

  // Library picker added items — appended to the project's media list with
  // their existing URLs. No upload happens; the same Blob URL is now
  // referenced from both the original location and this project.
  const handleLibraryPick = async (picks: { name: string; url: string }[]) => {
    if (picks.length === 0) return
    const next = [...media, ...picks.map(p => ({ name: p.name, path: p.url }))]
    await persist(next)
    setStatus(`✓ Added ${picks.length} from library`)
    setTimeout(() => setStatus(null), 1800)
  }

  const handleReorder = async (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= media.length || to >= media.length) return
    const next = [...media]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    await persist(next)
  }

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-[10010]"
            style={{ background: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(2px)' }}
          />
          {/* Drawer — z-index sits above the site header (10000) and the
              minimized-header restore pill (10001) so admin status messages
              are never obscured. */}
          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.3, ease: [0.32, 0.72, 0, 1] }}
            className="fixed top-0 right-0 bottom-0 z-[10011] flex flex-col"
            style={{
              width: 'min(520px, 94vw)',
              background: '#111',
              color: '#fff',
              borderLeft: '1px solid rgba(255,255,255,0.08)',
              boxShadow: '-10px 0 40px rgba(0,0,0,0.5)',
            }}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
              <div>
                <h3 className="text-[12px] font-bold uppercase tracking-[0.12em]">{client} — Media</h3>
                <p className="text-white/40 text-[8px] mt-1 uppercase tracking-[0.1em]">
                  {media.length} item{media.length !== 1 ? 's' : ''}
                  {hiddenCount > 0 ? ` · ${hiddenCount} hidden` : ''}
                  {folderLeftovers.length > 0 ? ` · ${folderLeftovers.length} in folder only` : ''}
                  {' · drag to reorder'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {/* Index preview off: the index page shows a coloured
                    stand-in card for this project instead of its media. */}
                <button
                  onClick={() => saveIndexPreview(indexPreview === 'none' ? '' : 'none')}
                  className={`px-2.5 py-1 rounded-full text-[7px] uppercase tracking-[0.1em] font-bold border transition-all ${
                    indexPreview === 'none'
                      ? 'bg-white text-black border-white'
                      : 'text-white/70 border-white/20 hover:bg-white/10 hover:text-white'
                  }`}
                  title={indexPreview === 'none'
                    ? 'The index shows a stand-in card for this project. Click to show its media again.'
                    : "Don't show this project's media in the index preview — show a stand-in card instead"}
                >
                  {indexPreview === 'none' ? '● No index preview' : '○ No index preview'}
                </button>
                {/* Select / deselect all, always reachable. Deselect used to
                    be an 8px lowercase "clear" wedged inside the selection
                    toolbar, which is the wrong place for it — the moment you
                    most want to drop a selection is mid-rejig, when you're
                    looking at the list, not at the toolbar. */}
                {media.length > 0 && (
                  <button
                    onClick={allSelected ? clearSelected : selectAll}
                    className="px-2.5 py-1 rounded-full text-[7px] uppercase tracking-[0.1em] font-bold text-white/70 border border-white/20 hover:bg-white/10 hover:text-white transition-all"
                    title={allSelected ? 'Deselect everything' : 'Select every item in this project'}
                  >
                    {allSelected ? 'Deselect all' : `Select all (${media.length})`}
                  </button>
                )}
                {media.length > 0 && selected.size > 0 && !allSelected && (
                  <button
                    onClick={clearSelected}
                    className="px-2.5 py-1 rounded-full text-[7px] uppercase tracking-[0.1em] font-bold text-white/70 border border-white/20 hover:bg-white/10 hover:text-white transition-all"
                    title={`Deselect the ${selected.size} currently selected`}
                  >
                    Deselect all ({selected.size})
                  </button>
                )}
                {media.length > 0 && selected.size === 0 && (
                  <button
                    onClick={() => runDownload('all')}
                    disabled={downloading}
                    className="px-2.5 py-1 rounded-full text-[7px] uppercase tracking-[0.1em] font-bold text-white/70 border border-white/20 hover:bg-white/10 hover:text-white transition-all disabled:opacity-40 disabled:cursor-wait"
                    title="Download every file in this project as a ZIP"
                  >
                    {downloading
                      ? (downloadProgress ? `⏳ ${downloadProgress.done}/${downloadProgress.total}` : '⏳')
                      : `↓ Download all (${media.length})`}
                  </button>
                )}
                <button
                  onClick={onClose}
                  className="w-8 h-8 rounded-full flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10 transition-all"
                  aria-label="Close"
                >
                  ✕
                </button>
              </div>
            </div>

            {status && (() => {
              // Pill colour follows status prefix: ✓ green, ✗ red, ⟳ /
              // upload-progress yellow. Bigger and pill-shaped now so the
              // user can actually see the auto-save firing — the old
              // small <p> blended into the panel header.
              const isOk = status.startsWith('✓')
              const isErr = status.startsWith('✗')
              const palette = isOk
                ? { bg: 'rgba(34,197,94,0.15)', fg: 'rgb(74,222,128)', border: 'rgba(74,222,128,0.35)' }
                : isErr
                  ? { bg: 'rgba(248,113,113,0.15)', fg: 'rgb(248,113,113)', border: 'rgba(248,113,113,0.4)' }
                  : { bg: 'rgba(234,179,8,0.12)', fg: 'rgb(250,204,21)', border: 'rgba(250,204,21,0.3)' }
              return (
                <div
                  className="mx-5 mt-3 text-[10px] font-bold uppercase tracking-[0.08em] px-3 py-1.5 rounded-full self-start inline-block"
                  style={{ background: palette.bg, color: palette.fg, border: `1px solid ${palette.border}`, width: 'fit-content' }}
                >
                  {status}
                </div>
              )
            })()}

            {/* Grouping toolbar — appears whenever rows are selected */}
            {selected.size > 0 && (
              <div className="mx-5 mt-3 p-2.5 rounded-lg border border-white/15 bg-white/5 flex flex-wrap items-center gap-2 text-[8px] uppercase tracking-[0.1em]">
                <span className="text-white/80 font-bold">{selected.size} selected</span>
                <button
                  onClick={clearSelected}
                  className="px-2 py-0.5 rounded text-[7px] font-bold text-white/60 border border-white/20 hover:bg-white/10 hover:text-white"
                >
                  Deselect all
                </button>
                <div className="flex-1" />
                <button
                  onClick={groupSelectedAsRow}
                  disabled={selected.size < 2}
                  className="px-2.5 py-1 rounded text-[7px] font-bold text-green-400 border border-green-400/30 hover:bg-green-400/10 disabled:opacity-30 disabled:cursor-not-allowed"
                  title="Place selected items side-by-side in one row on the page"
                >
                  Group as row
                </button>
                <button
                  onClick={ungroupSelected}
                  disabled={!selectionHasGrouped}
                  className="px-2.5 py-1 rounded text-[7px] font-bold text-white/70 border border-white/20 hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed"
                >
                  Ungroup
                </button>
                <button
                  onClick={() => runDownload('selected')}
                  disabled={downloading}
                  className="px-2.5 py-1 rounded text-[7px] font-bold text-white/80 border border-white/25 hover:bg-white/10 disabled:opacity-40 disabled:cursor-wait"
                  title="Download original files for the selected items as a ZIP"
                >
                  {downloading
                    ? (downloadProgress ? `⏳ ${downloadProgress.done}/${downloadProgress.total}` : '⏳ Zipping…')
                    : `↓ Download (${selected.size})`}
                </button>
              </div>
            )}

            {/* Item list */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-2">
              <p className="text-white/50 text-[8px] uppercase tracking-[0.12em] font-bold">
                On the page ({media.length})
              </p>
              {media.length === 0 && (
                <p className="text-white/30 text-[9px] py-8 text-center">
                  No media yet. Click <span className="text-white/60 font-bold">Add</span> below to upload.
                </p>
              )}
              {/* Compute the visible "Row N" labels — one number per distinct
                  rowId encountered (in order), so the user can see at a glance
                  which items will end up in the same row on the page. */}
              {(() => null)()}
              {media.map((item, i) => {
                const indicatorAbove = dragOver === i && dragSrc !== null && dragSrc > i
                const indicatorBelow = dragOver === i && dragSrc !== null && dragSrc < i
                const inGroup = !!item.rowId
                // Distinct row-index for label/colour: walk earlier items and
                // count distinct rowIds.
                let rowLabel = ''
                let rowColor: string | undefined
                if (inGroup) {
                  const seen: string[] = []
                  for (let k = 0; k <= i; k++) {
                    const r = media[k]?.rowId
                    if (r && !seen.includes(r)) seen.push(r)
                  }
                  const num = seen.indexOf(item.rowId!) + 1
                  rowLabel = `Row ${num}`
                  // Deterministic hue per rowId
                  let h = 0
                  for (const ch of item.rowId!) h = (h * 31 + ch.charCodeAt(0)) & 0xffff
                  rowColor = `hsl(${h % 360} 70% 60%)`
                }
                return (
                  <div
                    key={`${item.path}-${i}`}
                    draggable
                    onDragStart={(e) => {
                      setDragSrc(i)
                      e.dataTransfer.effectAllowed = 'move'
                      try { e.dataTransfer.setData('text/plain', String(i)) } catch {}
                    }}
                    onDragOver={(e) => {
                      e.preventDefault()
                      if (dragSrc !== null && dragSrc !== i) setDragOver(i)
                    }}
                    onDragLeave={(e) => {
                      if (e.currentTarget.contains(e.relatedTarget as Node)) return
                      setDragOver(prev => prev === i ? null : prev)
                    }}
                    onDrop={(e) => {
                      e.preventDefault()
                      if (dragSrc !== null && dragSrc !== i) handleReorder(dragSrc, i)
                      setDragSrc(null)
                      setDragOver(null)
                    }}
                    onDragEnd={() => { setDragSrc(null); setDragOver(null) }}
                    className="flex items-center gap-3 p-2 rounded-lg border border-white/8 bg-white/3 hover:bg-white/5 transition-colors group"
                    style={{
                      opacity: dragSrc === i ? 0.4 : item.hidden ? 0.55 : 1,
                      borderLeft: inGroup ? `3px solid ${rowColor}` : '3px solid transparent',
                      borderTop: indicatorAbove ? '2px solid rgba(255,255,255,0.6)' : undefined,
                      borderBottom: indicatorBelow ? '2px solid rgba(255,255,255,0.6)' : undefined,
                      cursor: dragSrc === i ? 'grabbing' : 'default',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={selected.has(i)}
                      onChange={() => { /* state via onClick to capture shiftKey */ }}
                      onClick={(e) => { e.stopPropagation(); toggleSelected(i, e.shiftKey) }}
                      className="accent-white cursor-pointer flex-shrink-0"
                      title="Click to toggle · Shift+click to select a range"
                    />
                    <span className="text-white/30 group-hover:text-white/60 text-[14px] select-none" style={{ cursor: 'grab' }} title="Drag to reorder">
                      ⋮⋮
                    </span>
                    <div className="w-14 h-14 rounded overflow-hidden bg-black flex-shrink-0">
                      {item.path && (isVideo(item.path) ? (
                        <video src={item.path} muted className="w-full h-full object-cover" />
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={item.path} alt="" className="w-full h-full object-cover" />
                      ))}
                    </div>
                    <div className="flex-1 min-w-0">
                      {/* Full filename, wrapped — never truncated. The
                          size + date-added line under it comes from the
                          storage listing fetched on open. */}
                      <p className="text-white/80 text-[10px] break-all leading-snug" title={item.path}>
                        {String(i + 1).padStart(2, '0')} · {item.name || item.path?.split('/').pop()}
                      </p>
                      {(() => {
                        const meta = item.path ? metaByUrl.get(item.path) : undefined
                        const date = formatDate(meta?.uploadedAt)
                        if (!meta || (!date && !(meta.size > 0))) return null
                        return (
                          <p className="text-white/35 text-[7px] uppercase tracking-[0.08em] mt-0.5">
                            {meta.size > 0 ? formatSize(meta.size) : 'static file'}
                            {date ? ` · added ${date}` : ''}
                          </p>
                        )
                      })()}
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        <span className="text-white/30 text-[7px] uppercase tracking-[0.1em] flex-shrink-0">
                          {item.path ? (isVideo(item.path) ? 'Video' : 'Image') : '—'}
                        </span>
                        {item.hidden && (
                          <span
                            className="text-[7px] uppercase tracking-[0.1em] font-bold px-1.5 py-0.5 rounded-sm flex-shrink-0"
                            style={{ background: 'rgba(245,158,11,0.14)', color: 'rgb(251,191,36)', border: '1px solid rgba(251,191,36,0.4)' }}
                            title="Not shown on the page — the file stays in the folder and the slot keeps its layout"
                          >
                            Hidden
                          </span>
                        )}
                        {rowLabel && (
                          <span
                            className="text-[7px] uppercase tracking-[0.1em] font-bold px-1.5 py-0.5 rounded-sm flex-shrink-0"
                            style={{ background: `${rowColor}22`, color: rowColor, border: `1px solid ${rowColor}66` }}
                          >
                            {rowLabel}
                          </span>
                        )}
                        <select
                          value={item.aspect || '16/9'}
                          onChange={(e) => {
                            const next = media.map((m, j) => j === i ? { ...m, aspect: e.target.value } : m)
                            persist(next)
                          }}
                          onClick={(e) => e.stopPropagation()}
                          onMouseDown={(e) => e.stopPropagation()}
                          className="text-[8px] px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-white/70 outline-none focus:border-white/25 cursor-pointer"
                          title="Aspect ratio on the project page"
                        >
                          {ASPECT_OPTIONS.map(opt => (
                            <option key={opt.value} value={opt.value} className="bg-zinc-900 text-white">
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        <select
                          value={item.widthPct ?? 100}
                          onChange={(e) => {
                            const next = media.map((m, j) => j === i ? { ...m, widthPct: Number(e.target.value) } : m)
                            persist(next)
                          }}
                          onClick={(e) => e.stopPropagation()}
                          onMouseDown={(e) => e.stopPropagation()}
                          className="text-[8px] px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-white/70 outline-none focus:border-white/25 cursor-pointer"
                          title="Width as % of column. Smaller items are horizontally centered."
                        >
                          {WIDTH_OPTIONS.map(opt => (
                            <option key={opt.value} value={opt.value} className="bg-zinc-900 text-white">
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        {/* Videos only — an image has nothing to bounce.
                            Opt-in per clip: it flatters a slow orbit or a
                            build, and wrecks anything cut to land on its
                            own loop point. */}
                        {isVideo(item.path) && (
                          <label
                            onClick={(e) => e.stopPropagation()}
                            onMouseDown={(e) => e.stopPropagation()}
                            className="flex items-center gap-1 text-[8px] uppercase tracking-[0.1em] font-bold text-white/45 hover:text-white/80 cursor-pointer select-none"
                            title="Play forwards then backwards instead of cutting back to the first frame"
                          >
                            <input
                              type="checkbox"
                              checked={!!item.bounce}
                              onChange={(e) => {
                                const on = e.target.checked
                                const next = media.map((m, j) =>
                                  j === i ? { ...m, bounce: on || undefined } : m,
                                )
                                persist(next)
                              }}
                              className="accent-white cursor-pointer"
                            />
                            Bounce
                          </label>
                        )}
                      </div>
                      {/* Focus / crop anchor: 3×3 grid of buttons. Click a
                          cell to pin which part of the image stays visible
                          when the frame's aspect ratio doesn't match the
                          source's (object-cover crops; object-position chooses
                          what's preserved). */}
                      <div
                        className="grid grid-cols-3 gap-[2px] mt-1.5 w-fit"
                        title="Crop focus point — controls which part of the image stays visible"
                        onClick={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                      >
                        {ANCHOR_GRID.map(a => {
                          const active = (item.objectPos || 'center center') === a.value
                          return (
                            <button
                              key={a.value}
                              onClick={() => {
                                const next = media.map((m, j) => j === i ? { ...m, objectPos: a.value } : m)
                                persist(next)
                              }}
                              className={`w-3 h-3 rounded-[2px] text-[7px] flex items-center justify-center transition-colors ${
                                active
                                  ? 'bg-blue-400/80 text-white'
                                  : 'bg-white/8 text-white/40 hover:bg-white/15 hover:text-white/70'
                              }`}
                              aria-label={`Focus: ${a.value}`}
                            >
                              {a.label}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        const next = media.map((m, j) =>
                          j === i ? { ...m, hidden: m.hidden ? undefined : true } : m,
                        )
                        persist(next)
                      }}
                      className={`px-2.5 py-1 rounded text-[7px] uppercase tracking-[0.1em] font-bold border transition-all ${
                        item.hidden
                          ? 'text-amber-300/90 border-amber-300/35 hover:bg-amber-300/10'
                          : 'text-white/55 border-white/20 hover:bg-white/10'
                      }`}
                      title={item.hidden
                        ? 'Hidden on the page — click to show it again (its spot and layout were kept)'
                        : 'Showing on the page — click to tick it off (keeps its spot, layout and file)'}
                    >
                      {item.hidden ? 'Show' : 'Hide'}
                    </button>
                    {item.path && (
                      <button
                        onClick={() => saveIndexPreview(indexPreview === item.path ? '' : item.path!)}
                        className={`px-2.5 py-1 rounded text-[7px] uppercase tracking-[0.1em] font-bold border transition-all ${
                          indexPreview === item.path
                            ? 'text-black bg-white border-white'
                            : 'text-white/55 border-white/20 hover:bg-white/10'
                        }`}
                        title={indexPreview === item.path
                          ? 'This is the index preview — click to go back to automatic'
                          : 'Use this as the preview square on the index page'}
                      >
                        {indexPreview === item.path ? '● Index' : '○ Index'}
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setReplacingIdx(i)
                        replaceFileRef.current?.click()
                      }}
                      disabled={uploadingIdx === i}
                      className="px-2.5 py-1 rounded text-[7px] uppercase tracking-[0.1em] font-bold text-blue-400/70 border border-blue-400/20 hover:bg-blue-400/10 transition-all disabled:opacity-40"
                      title="Replace with a new upload"
                    >
                      {uploadingIdx === i ? '…' : 'Replace'}
                    </button>
                    <button
                      onClick={() => setReplaceLibIdx(i)}
                      disabled={uploadingIdx === i}
                      className="px-2 py-1 rounded text-[9px] font-bold text-blue-400/70 border border-blue-400/20 hover:bg-blue-400/10 transition-all disabled:opacity-40"
                      title="Replace from the library — swap in a file that's already uploaded"
                      aria-label="Replace from library"
                    >
                      ⌕
                    </button>
                    <button
                      onClick={() => handleDelete(i)}
                      className="px-2 py-1 rounded text-[8px] text-red-400/60 hover:text-red-400 hover:bg-red-400/10 transition-all"
                      aria-label="Remove from page"
                      title="Remove from the page — the file stays in Project media below"
                    >
                      ✕
                    </button>
                  </div>
                )
              })}

              {/* Project media: every file that belongs to this project —
                  its Blob folder plus anything on the page from elsewhere.
                  Ticked = on the page. Untick takes it off the page (the
                  file stays); Delete removes it from the whole site. */}
              {projectFiles.length > 0 && (
                <div className="pt-4 mt-3 border-t border-white/10 space-y-2">
                  <p className="text-white/50 text-[8px] uppercase tracking-[0.12em] font-bold">
                    Project media ({projectFiles.length})
                    <span className="text-white/30 font-normal normal-case tracking-normal ml-2">
                      ticked = on the page
                    </span>
                  </p>
                  {projectFiles.map((f) => {
                    const date = formatDate(f.uploadedAt)
                    return (
                      <div
                        key={f.url}
                        className={`flex items-center gap-3 p-2 rounded-lg border ${f.onPage ? 'border-white/10 bg-white/3' : 'border-dashed border-white/12 bg-white/2'}`}
                        style={{ opacity: deletingUrl === f.url ? 0.5 : 1 }}
                      >
                        <input
                          type="checkbox"
                          checked={f.onPage}
                          onChange={() => {
                            if (f.onPage) persist(media.filter(m => m.path !== f.url))
                            else persist([...media, { name: f.name, path: f.url }])
                          }}
                          className="accent-green-400 cursor-pointer flex-shrink-0 w-3.5 h-3.5"
                          title={f.onPage ? 'On the page — untick to take it off (the file stays here)' : 'Not on the page — tick to place it (no re-upload)'}
                        />
                        <div className="w-14 h-14 rounded overflow-hidden bg-black flex-shrink-0">
                          {isVideo(f.url) ? (
                            <video src={f.url} muted preload="metadata" className="w-full h-full object-cover" />
                          ) : (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={f.url} alt="" className="w-full h-full object-cover" loading="lazy" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-white/70 text-[10px] break-all leading-snug">{f.name}</p>
                          <p className="text-white/35 text-[7px] uppercase tracking-[0.08em] mt-0.5">
                            {f.onPage ? 'on the page' : 'not on the page'}
                            {f.size > 0 ? ` · ${formatSize(f.size)}` : ''}
                            {date ? ` · added ${date}` : ''}
                            {f.from ? ` · from ${f.from}` : ''}
                          </p>
                        </div>
                        <button
                          onClick={() => deleteFromSite(f.url, f.name)}
                          disabled={deletingUrl !== null}
                          className="px-2.5 py-1 rounded text-[7px] uppercase tracking-[0.1em] font-bold text-red-400/75 border border-red-400/30 hover:bg-red-400/10 hover:text-red-400 transition-all flex-shrink-0 disabled:opacity-40"
                          title="Delete this file from the whole site — shows where it's used first"
                        >
                          {deletingUrl === f.url ? '…' : 'Delete from site'}
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Footer: upload quality + mirror toggle + Add button */}
            <div className="px-5 py-3 border-t border-white/10 space-y-3">
              {/* Applies to every MP4 this drawer uploads — "+ Add new" and
                  the per-item Replace alike. */}
              <div className="flex items-center gap-2 text-[8px] uppercase tracking-[0.1em]">
                <span className="text-white/70 flex-shrink-0">Video uploads</span>
                <select
                  value={videoQuality}
                  onChange={(e) => setVideoQuality(e.target.value as VideoQuality | 'original')}
                  className="flex-1 px-2 py-1 rounded bg-white/5 border border-white/10 text-white/80 outline-none focus:border-white/25 cursor-pointer text-[9px]"
                  title="How MP4 videos upload. Original keeps the exact file you exported — pick it when compression causes stepping or banding. Other formats always upload untouched."
                >
                  <option value="standard" className="bg-zinc-900">Compressed — standard (small file)</option>
                  <option value="hero" className="bg-zinc-900">Compressed — high quality</option>
                  <option value="original" className="bg-zinc-900">Original — no compression</option>
                </select>
                {/* Untick to stock the project's folder without changing
                    the page: uploads join the list ticked off (Hidden)
                    and can be shown later with one click. */}
                <label
                  className="flex items-center gap-1.5 text-white/70 cursor-pointer select-none flex-shrink-0"
                  title="Unticked: uploads land hidden — in the folder and in this list, but not on the page until you press Show"
                >
                  <input
                    type="checkbox"
                    checked={placeVisible}
                    onChange={(e) => setPlaceVisible(e.target.checked)}
                    className="accent-blue-400"
                  />
                  Visible on page
                </label>
              </div>
              {/* Mirror-to-Misc inline controls. Always visible so the user
                  can see whether the next upload will be mirrored and edit
                  the tags before clicking Add. */}
              <div className="flex items-center gap-2 text-[8px] uppercase tracking-[0.1em]">
                <label className="flex items-center gap-1.5 text-white/70 cursor-pointer select-none flex-shrink-0">
                  <input
                    type="checkbox"
                    checked={mirrorOn}
                    onChange={(e) => setMirrorOn(e.target.checked)}
                    className="accent-blue-400"
                  />
                  Mirror to /misc
                </label>
                <select
                  value={mirrorSide}
                  onChange={(e) => setMirrorSide(e.target.value as '3d' | 'gen')}
                  disabled={!mirrorOn}
                  className="flex-1 px-2 py-1 rounded bg-white/5 border border-white/10 text-white/80 outline-none focus:border-white/25 cursor-pointer text-[9px] disabled:opacity-30"
                  title="Which side of /misc the card lands on"
                >
                  <option value="3d" className="bg-zinc-900">3D &amp; Motion</option>
                  <option value="gen" className="bg-zinc-900">Generative</option>
                </select>
              </div>
              {mirrorOn && (
                <p className="text-white/35 text-[7px] uppercase tracking-[0.1em] -mt-1">
                  Each upload will create a /misc card titled <span className="text-white/55">{mirror?.client || client}</span>
                </p>
              )}
              <input
                ref={fileRef}
                type="file"
                className="hidden"
                accept="image/*,video/*"
                multiple
                onChange={(e) => {
                  handleAdd(e.target.files)
                  if (fileRef.current) fileRef.current.value = ''
                }}
              />
              <input
                ref={replaceFileRef}
                type="file"
                className="hidden"
                accept="image/*,video/*"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f && replacingIdx !== null) handleReplace(replacingIdx, f)
                  if (replaceFileRef.current) replaceFileRef.current.value = ''
                }}
              />
              {/* Two-button row: upload new vs pick from library. The
                  library opens a left-side drawer with every existing Blob
                  so the user can reuse media (home videos in a Gen project,
                  another project's clip, etc.) without re-uploading. */}
              <div className="flex gap-2">
                <button
                  onClick={() => fileRef.current?.click()}
                  disabled={uploading}
                  className="flex-1 py-2.5 rounded-full text-[9px] uppercase tracking-[0.12em] font-bold text-white/80 border border-white/20 hover:bg-white/5 hover:scale-[1.01] active:scale-[0.99] transition-all disabled:opacity-50"
                >
                  {uploading ? 'Uploading…' : '+ Add new'}
                </button>
                <button
                  onClick={() => setLibraryOpen(true)}
                  disabled={uploading}
                  className="flex-1 py-2.5 rounded-full text-[9px] uppercase tracking-[0.12em] font-bold text-blue-300/85 border border-blue-300/30 hover:bg-blue-400/10 hover:scale-[1.01] active:scale-[0.99] transition-all disabled:opacity-50"
                  title="Pick existing media from the library — reuses the Blob URL, no re-upload"
                >
                  ⌕ From library
                </button>
              </div>
            </div>
          </motion.aside>
          {/* One drawer, two jobs: "From library" appends picks, an item's
              ⌕ button swaps that item's file (single-select, opened on the
              matching media type — the whole store stays reachable through
              the drawer's own filters). */}
          <MediaLibraryPicker
            open={libraryOpen || replaceLibIdx !== null}
            onClose={() => { setLibraryOpen(false); setReplaceLibIdx(null) }}
            single={replaceLibIdx !== null}
            initialType={
              replaceLibIdx !== null
                ? (isVideo(media[replaceLibIdx]?.path) ? 'video' : 'image')
                : undefined
            }
            confirmLabel={replaceLibIdx !== null ? '⇄ Replace with this file' : undefined}
            onMutated={() => void refreshAfterManage()}
            onSelect={(picks) => {
              if (replaceLibIdx !== null) void handleLibraryReplace(replaceLibIdx, picks)
              else void handleLibraryPick(picks)
              setLibraryOpen(false)
              setReplaceLibIdx(null)
            }}
          />
        </>
      )}
    </AnimatePresence>
  )
}
