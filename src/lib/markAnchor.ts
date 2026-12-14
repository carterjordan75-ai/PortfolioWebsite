'use client'

/**
 * Where the XOXO letters sit inside an exported mark's frame, as
 * fractions of that frame (0.5, 0.5 = dead centre).
 *
 * A placement is "this point of the screen", and the point it means is
 * the centre of the MARK — not of the export's frame. Those differ when
 * the frame was drawn with room for arms or drift on one side: one sleep
 * mark's letters sit at 43% / 32% of its frame. Anchoring on the frame
 * put such a mark somewhere else than its placement said, and by an
 * amount that changed with its size — so the px width cap, which the
 * admin preview doesn't apply, slid it off centre on every desktop.
 * Anchoring on the letters makes size irrelevant to position.
 *
 * Measured from the static geometry (the four `.bl` letter groups, no
 * stylesheet, no animation), which matches the mark's resting pose. The
 * artwork itself only ever plays in a sandboxed frame; this copy is
 * script-free, invisible, and removed as soon as it has been measured.
 */

export type MarkAnchor = { ax: number; ay: number }

const CENTRE: MarkAnchor = { ax: 0.5, ay: 0.5 }
const cache = new Map<string, MarkAnchor>()

const keyOf = (html: string) => `${html.length}:${html.slice(0, 120)}:${html.slice(-200)}`

export function markAnchor(html: string | undefined | null): MarkAnchor {
  if (!html || typeof document === 'undefined') return CENTRE
  const key = keyOf(html)
  const hit = cache.get(key)
  if (hit) return hit

  let result = CENTRE
  let host: HTMLDivElement | null = null
  try {
    const parsed = new DOMParser().parseFromString(html, 'text/html')
    const svg = parsed.querySelector('svg.xl')
    if (svg && svg.getAttribute('viewBox')) {
      const el = document.importNode(svg, true) as SVGSVGElement
      // Inert copy: no site styles can match it, nothing in it can run
      // or animate, and it never paints.
      el.removeAttribute('class')
      el.querySelectorAll('style,script,foreignObject,animate,animateTransform,animateMotion,set')
        .forEach(n => n.remove())
      for (const n of [el, ...Array.from(el.querySelectorAll('*'))]) {
        for (const a of Array.from(n.attributes)) {
          if (/^on/i.test(a.name)) n.removeAttribute(a.name)
        }
      }
      el.setAttribute('width', '1000')
      el.removeAttribute('height')
      host = document.createElement('div')
      host.setAttribute('aria-hidden', 'true')
      host.style.cssText =
        'position:fixed;left:-30000px;top:0;width:1000px;visibility:hidden;pointer-events:none;contain:strict;height:2000px'
      host.appendChild(el)
      document.body.appendChild(host)

      const frame = el.getBoundingClientRect()
      let L = Infinity, T = Infinity, R = -Infinity, B = -Infinity
      el.querySelectorAll('.bl').forEach(g => {
        const q = g.getBoundingClientRect()
        if (!q.width && !q.height) return
        L = Math.min(L, q.left); T = Math.min(T, q.top)
        R = Math.max(R, q.right); B = Math.max(B, q.bottom)
      })
      if (R > L && B > T && frame.width > 0 && frame.height > 0) {
        const ax = ((L + R) / 2 - frame.left) / frame.width
        const ay = ((T + B) / 2 - frame.top) / frame.height
        // A centre outside the frame means the geometry wasn't what we
        // expect — fall back to the frame rather than throw the mark away.
        if (ax > 0 && ax < 1 && ay > 0 && ay < 1) result = { ax, ay }
      }
    }
  } catch {
    /* unmeasurable: frame centre, as before */
  } finally {
    host?.remove()
  }
  cache.set(key, result)
  return result
}

/** CSS translate that puts the anchor (not the box's middle) on left/top. */
export const anchorTranslate = (a: MarkAnchor) =>
  `${(-a.ax * 100).toFixed(2)}% ${(-a.ay * 100).toFixed(2)}%`
