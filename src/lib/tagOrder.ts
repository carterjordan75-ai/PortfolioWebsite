/**
 * One fixed order for a project's category tags wherever they're shown,
 * so "3D / Motion" never appears as "Motion / 3D" just because the tags
 * were ticked in a different order. Tags outside this list keep their
 * own order, after these.
 */
const ORDER = ['3D', 'Motion', 'Generative', 'Illustration']

const rank = (t: string) => {
  const i = ORDER.findIndex(o => o.toLowerCase() === t.trim().toLowerCase())
  return i === -1 ? ORDER.length : i
}

export function orderTags<T extends string>(tags: readonly T[] | undefined | null): T[] {
  return (tags || [])
    .map((t, i) => ({ t, i }))
    .sort((a, b) => rank(a.t) - rank(b.t) || a.i - b.i)
    .map(x => x.t)
}

export const formatTags = (tags: readonly string[] | undefined | null, sep = ' / ') =>
  orderTags(tags).join(sep)
