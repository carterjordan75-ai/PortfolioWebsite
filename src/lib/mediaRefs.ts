/**
 * Finding and stripping references to one media URL inside admin state
 * documents (state/*.json). Used by /api/media-manage's `usage` and
 * `delete` actions — "delete from site" means: take the file out of every
 * place that shows it, THEN remove the file, so nothing is left pointing
 * at a dead URL.
 *
 * Reference equality is whole-string, the same rule the orphan sweep
 * (storage-list collectUrls) and the rename rewrite use.
 */

const REF_KEYS = ['path', 'src', 'url'] as const

const isRefObject = (v: unknown, url: string): boolean =>
  !!v && typeof v === 'object' && !Array.isArray(v) &&
  REF_KEYS.some(k => (v as Record<string, unknown>)[k] === url)

/**
 * Returns a copy of `node` with `url` removed:
 *  - an array element that IS the url, or is an object whose path / src /
 *    url is the url (a media item, a home video, a misc card), is dropped;
 *  - any other field holding exactly the url (heroMedia, thumbnail,
 *    indexPreview, logoPath…) is cleared to ''. Every reader of those
 *    fields already treats '' as "unset" and falls back.
 * `stats.n` counts references removed.
 */
export function removeRefs(node: unknown, url: string, stats: { n: number }): unknown {
  if (typeof node === 'string') {
    if (node === url) { stats.n++; return '' }
    return node
  }
  if (Array.isArray(node)) {
    const out: unknown[] = []
    for (const v of node) {
      if (v === url || isRefObject(v, url)) { stats.n++; continue }
      out.push(removeRefs(v, url, stats))
    }
    return out
  }
  if (node && typeof node === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) out[k] = removeRefs(v, url, stats)
    return out
  }
  return node
}

/** Count references to `url` anywhere under `node`. */
export function countRefs(node: unknown, url: string): number {
  if (typeof node === 'string') return node === url ? 1 : 0
  if (Array.isArray(node)) return node.reduce<number>((n, v) => n + countRefs(v, url), 0)
  if (node && typeof node === 'object') {
    let n = 0
    for (const v of Object.values(node as Record<string, unknown>)) n += countRefs(v, url)
    return n
  }
  return 0
}

/**
 * Human-readable places a document uses the url, for the confirm dialog.
 * Projects are named by client/title; pages by page id; misc and the rest
 * by the document itself.
 */
export function describeUsage(key: string, doc: unknown, url: string): string[] {
  const name = key.replace(/^state\//, '').replace(/\.json$/, '')
  if (name === 'admin-projects' && doc && typeof doc === 'object') {
    const out: string[] = []
    for (const [slug, p] of Object.entries(doc as Record<string, unknown>)) {
      if (countRefs(p, url) === 0) continue
      const rec = (p || {}) as Record<string, unknown>
      out.push(`Project: ${String(rec.client || rec.title || slug)}`)
    }
    return out
  }
  if (name === 'pages' && doc && typeof doc === 'object') {
    const pages = ((doc as Record<string, unknown>).pages ?? doc) as Record<string, unknown>
    const out: string[] = []
    for (const [id, pg] of Object.entries(pages || {})) {
      if (countRefs(pg, url) === 0) continue
      out.push(id === 'home-page' ? 'Home page videos' : `Page: ${id}`)
    }
    return out.length ? out : ['Pages']
  }
  if (name === 'misc') return ['Misc gallery']
  return [name]
}
