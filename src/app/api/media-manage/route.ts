import { NextRequest, NextResponse } from 'next/server'
import { copy, del, list } from '@vercel/blob'
import { blobConfigured, listVersionedJson, writeVersionedJson } from '@/lib/blobStore'
import { removeRefs, countRefs, describeUsage } from '@/lib/mediaRefs'

/**
 * Rename / move a media blob WITHOUT breaking anything that points at it.
 *
 * Blob URLs are the keys the whole admin state is written in — a project
 * item's `path`, a home row's `src`, a misc card's `src` are all the same
 * string. So "rename a file" is really three operations that must land in
 * this order:
 *
 *   1. copy the blob to its new pathname (the new URL now exists)
 *   2. rewrite every state/*.json document, swapping the old URL for the
 *      new one wherever it appears (versioned writes, so read-after-write
 *      holds and nothing is served stale)
 *   3. delete the old blob — ONLY once every rewrite succeeded
 *
 * If step 2 fails partway, the old blob is left in place and the response
 * says which documents still point at it: both URLs resolve, nothing on
 * the site breaks, and the operation can be re-run.
 *
 * Refused outright:
 *   - /assets/... paths — committed files in the repo, not blobs.
 *   - media/look/, media/look-pins/, media/dailies/ — those systems keep
 *     their references in their own stores (per-file meta blobs, the
 *     dailies DB) that this rewrite does not walk. Renaming under them
 *     would strand those references. They have their own admin surfaces.
 */

export const dynamic = 'force-dynamic'
const NO_CACHE = { headers: { 'Cache-Control': 'no-store, max-age=0' } }

const RESERVED = ['media/look/', 'media/look-pins/', 'media/dailies/']

const MIME: Record<string, string> = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif',
  '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.mov': 'video/quicktime', '.m4v': 'video/x-m4v',
}

function extOf(pathname: string): string {
  const m = /\.[^.\/]+$/.exec(pathname)
  return m ? m[0].toLowerCase() : ''
}

function slugifyStem(s: string): string {
  return s.toLowerCase().replace(/\.[^.]*$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80)
}

/**
 * Swap `from` for `to` everywhere it appears as a whole string value —
 * the same equality the orphan sweep's collectUrls uses, so anything the
 * sweep would count as a reference is exactly what gets rewritten.
 *
 * Where the swapped value sat under a media-reference key (`path` /
 * `src` / `url`), sibling `name` / `fileName` display fields are synced
 * to the new filename too, so lists don't show the old name over the
 * new file.
 */
function rewriteRefs(
  node: unknown,
  from: string,
  to: string,
  toName: string,
  stats: { n: number },
): unknown {
  if (typeof node === 'string') {
    if (node === from) { stats.n++; return to }
    return node
  }
  if (Array.isArray(node)) return node.map(v => rewriteRefs(v, from, to, toName, stats))
  if (node && typeof node === 'object') {
    const rec = node as Record<string, unknown>
    const hadRef = ['path', 'src', 'url'].some(k => rec[k] === from)
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(rec)) out[k] = rewriteRefs(v, from, to, toName, stats)
    if (hadRef) {
      if (typeof out.name === 'string') out.name = toName
      if (typeof out.fileName === 'string') out.fileName = toName
    }
    return out
  }
  return node
}

async function findBlob(pathname: string) {
  const { blobs } = await list({ prefix: pathname, limit: 20 })
  return blobs.find(b => b.pathname === pathname)
}

export async function POST(request: NextRequest) {
  if (!blobConfigured()) {
    return NextResponse.json({ error: 'Blob storage not configured.' }, { status: 503, ...NO_CACHE })
  }
  try {
    const body = await request.json()
    const action = String(body.action || '')
    const url = String(body.url || '')

    if (!/^https?:\/\//.test(url)) {
      return NextResponse.json(
        { error: 'Only uploaded files can be renamed or moved — this one is a static file committed in the repo.' },
        { status: 400, ...NO_CACHE },
      )
    }

    let oldPathname: string
    try {
      oldPathname = decodeURIComponent(new URL(url).pathname.replace(/^\//, ''))
    } catch {
      return NextResponse.json({ error: 'Bad file URL.' }, { status: 400, ...NO_CACHE })
    }
    if (!oldPathname.startsWith('media/')) {
      return NextResponse.json({ error: 'Only files under media/ can be managed here.' }, { status: 400, ...NO_CACHE })
    }
    const reserved = RESERVED.find(p => oldPathname.startsWith(p))
    if (reserved) {
      return NextResponse.json(
        { error: `Files under ${reserved} are managed by their own panel (Look archive / Dailies) and can't be renamed or moved from here.` },
        { status: 400, ...NO_CACHE },
      )
    }

    // ── usage / delete ──────────────────────────────────────────────
    // `usage` lists every place the file is shown (for the confirm).
    // `delete` removes the file from the site: strip every reference from
    // every state document FIRST, and only delete the blob once all those
    // rewrites landed. If any rewrite fails the file is kept, so nothing
    // is ever left pointing at a dead URL. This is an explicit, confirmed
    // "delete everywhere" — never a side effect of removing one reference.
    if (action === 'usage' || action === 'delete') {
      const docs = await listVersionedJson('state/')
      const usedIn: string[] = []
      const failures: string[] = []
      const parsed: Array<{ key: string; doc: unknown }> = []
      // The URL appears in the text but not as a whole value (e.g. inside
      // a JSON-encoded string field). We can't strip that cleanly, so a
      // delete is refused rather than leave a dead reference behind.
      const embedded: string[] = []
      for (const d of docs) {
        try {
          const res = await fetch(d.url, { cache: 'no-store' })
          if (!res.ok) { failures.push(d.key); continue }
          const text = await res.text()
          if (!text.includes(url)) continue
          const doc = JSON.parse(text)
          if (countRefs(doc, url) === 0) { embedded.push(d.key); continue }
          parsed.push({ key: d.key, doc })
          usedIn.push(...describeUsage(d.key, doc, url))
        } catch {
          failures.push(d.key)
        }
      }
      if (action === 'usage') {
        return NextResponse.json({ success: failures.length === 0, usedIn, failures, embedded }, NO_CACHE)
      }
      if (embedded.length > 0) {
        return NextResponse.json(
          { error: `The file is referenced inside ${embedded.join(', ')} in a way that can't be removed automatically — nothing was deleted.` },
          { status: 409, ...NO_CACHE },
        )
      }
      if (failures.length > 0) {
        return NextResponse.json(
          { error: `Couldn't read ${failures.join(', ')} to check where the file is used — nothing was deleted.` },
          { status: 500, ...NO_CACHE },
        )
      }
      let refsRemoved = 0
      const docsChanged: string[] = []
      for (const { key, doc } of parsed) {
        try {
          const stats = { n: 0 }
          const next = removeRefs(doc, url, stats)
          if (stats.n === 0) continue
          await writeVersionedJson(key, next)
          docsChanged.push(key)
          refsRemoved += stats.n
        } catch {
          failures.push(key)
        }
      }
      if (failures.length > 0) {
        return NextResponse.json(
          { error: `Removed from ${docsChanged.length} place(s), but ${failures.join(', ')} could not be updated — the file was kept so nothing breaks. Try again.`, docsChanged },
          { status: 500, ...NO_CACHE },
        )
      }
      const blob = await findBlob(oldPathname)
      if (blob) await del(blob.url)
      return NextResponse.json({ success: true, deleted: !!blob, refsRemoved, docsChanged, usedIn }, NO_CACHE)
    }

    const ext = extOf(oldPathname)
    const oldName = oldPathname.split('/').pop() || ''
    const oldDir = oldPathname.slice(0, oldPathname.length - oldName.length) // keeps trailing '/'

    let newPathname: string
    if (action === 'rename') {
      const stem = slugifyStem(String(body.toName || ''))
      if (!stem) return NextResponse.json({ error: 'New name is empty.' }, { status: 400, ...NO_CACHE })
      newPathname = `${oldDir}${stem}${ext}`
    } else if (action === 'move') {
      const toSection = String(body.toSection || '').replace(/^\/+|\/+$/g, '')
      const ok = /^projects\/[a-z0-9-]{1,80}$/.test(toSection) || /^[A-Za-z0-9_-]{1,80}$/.test(toSection)
      if (!ok || toSection === 'projects') {
        return NextResponse.json({ error: `"${toSection}" isn't a usable section.` }, { status: 400, ...NO_CACHE })
      }
      if (RESERVED.some(p => `media/${toSection}/`.startsWith(p))) {
        return NextResponse.json({ error: `Files can't be moved into ${toSection} from here — that folder has its own system.` }, { status: 400, ...NO_CACHE })
      }
      newPathname = `media/${toSection}/${oldName}`
    } else {
      return NextResponse.json({ error: 'Unknown action.' }, { status: 400, ...NO_CACHE })
    }

    const newName = newPathname.split('/').pop() || ''
    if (newPathname === oldPathname) {
      return NextResponse.json({ success: true, unchanged: true, url, pathname: oldPathname, name: oldName }, NO_CACHE)
    }

    // ── 1. Make the new URL exist ────────────────────────────────────
    const [srcBlob, targetBlob] = await Promise.all([findBlob(oldPathname), findBlob(newPathname)])
    if (!srcBlob && !targetBlob) {
      return NextResponse.json({ error: 'File not found in storage.' }, { status: 404, ...NO_CACHE })
    }
    let newUrl: string
    if (targetBlob) {
      // Same-size target + surviving source reads as OUR half-finished
      // earlier attempt (copy landed, rewrite didn't) — resume it. A
      // different-size file is somebody else's name: refuse to clobber.
      if (srcBlob && srcBlob.size !== targetBlob.size) {
        return NextResponse.json(
          { error: `A different file already exists at ${newPathname} — pick another name.` },
          { status: 409, ...NO_CACHE },
        )
      }
      newUrl = targetBlob.url
    } else {
      const copied = await copy(srcBlob!.url, newPathname, {
        access: 'public',
        addRandomSuffix: false,
        contentType: MIME[ext],
      })
      newUrl = copied.url
    }

    // ── 2. Repoint every state document ──────────────────────────────
    // Newest version of every state/*.json. Docs that don't mention the
    // URL are skipped on the raw text, so the big loader-art blobs are
    // never parsed for nothing.
    const docs = await listVersionedJson('state/')
    const docsChanged: string[] = []
    const failures: string[] = []
    let refsUpdated = 0
    for (const d of docs) {
      try {
        const res = await fetch(d.url, { cache: 'no-store' })
        if (!res.ok) { failures.push(d.key); continue }
        const text = await res.text()
        if (!text.includes(url)) continue
        const stats = { n: 0 }
        const next = rewriteRefs(JSON.parse(text), url, newUrl, newName, stats)
        if (stats.n === 0) continue
        await writeVersionedJson(d.key, next)
        docsChanged.push(d.key)
        refsUpdated += stats.n
      } catch {
        failures.push(d.key)
      }
    }

    // ── 3. Retire the old blob — only once nothing points at it ─────
    let deletedOld = false
    if (failures.length === 0 && srcBlob) {
      try { await del(srcBlob.url); deletedOld = true } catch { /* both copies exist; harmless */ }
    }

    return NextResponse.json(
      {
        success: failures.length === 0,
        url: newUrl,
        pathname: newPathname,
        name: newName,
        refsUpdated,
        docsChanged,
        deletedOld,
        ...(failures.length > 0
          ? { error: `Copied, but these documents could not be rewritten: ${failures.join(', ')}. The old file was kept so nothing breaks — run the same rename again to finish.` }
          : {}),
      },
      { status: failures.length === 0 ? 200 : 500, ...NO_CACHE },
    )
  } catch (err) {
    console.error('media-manage error:', err)
    return NextResponse.json({ error: String(err) }, { status: 500, ...NO_CACHE })
  }
}
