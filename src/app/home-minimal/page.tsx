'use client'

/**
 * Home, minimal: a study of the home page in the manner of a print
 * magazine's site. No header tile: a small centred wordmark and one line
 * of mono type sit straight on the work. One full-bleed film opens the
 * page; the rest follow as a quiet stack, alternating a pair of portrait
 * films with a full-width one, each with a short mono caption.
 *
 * Same data as the real home page (pages.json → home-page.videos, hidden
 * rows skipped). A preview route only — the live home page is untouched.
 */

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'
import { XOXO_LOGO_URL } from '@/lib/xoxoLogoUrl'

type HomeVideo = {
  src: string
  title?: string
  category?: string
  year?: string | number
  label?: string
  projectSlug?: string
  hidden?: boolean
}

const MONO = "ui-monospace, 'SF Mono', 'JetBrains Mono', Menlo, monospace"

/** Plays only while on screen, so a long stack of films stays light. */
function Film({ src, className, eager = false }: { src: string; className?: string; eager?: boolean }) {
  const ref = useRef<HTMLVideoElement | null>(null)
  useEffect(() => {
    const v = ref.current
    if (!v) return
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) v.play().catch(() => {})
      else v.pause()
    }, { threshold: 0.15 })
    io.observe(v)
    return () => io.disconnect()
  }, [])
  return (
    <video
      ref={ref}
      src={src}
      muted
      loop
      playsInline
      autoPlay={eager}
      preload={eager ? 'auto' : 'metadata'}
      className={`block w-full h-full object-cover ${className || ''}`}
    />
  )
}

function Caption({ v }: { v: HomeVideo }) {
  const title = v.title || v.label || ''
  const meta = [v.category, v.year].filter(Boolean).join(', ')
  const body = (
    <>
      <span className="underline underline-offset-[3px] decoration-[0.5px]">{title}</span>
      {meta && <span className="block mt-1 opacity-50">{meta}</span>}
    </>
  )
  return (
    <p className="mt-4 text-center text-[11px] leading-[1.4] uppercase tracking-[0.04em]" style={{ fontFamily: MONO }}>
      {v.projectSlug ? <Link href={`/work/${v.projectSlug}`} className="hover:opacity-60 transition-opacity">{body}</Link> : body}
    </p>
  )
}

function MelbourneTime() {
  const [t, setT] = useState('')
  useEffect(() => {
    const fmt = () => new Date().toLocaleTimeString('en-AU', {
      timeZone: 'Australia/Melbourne', hour: '2-digit', minute: '2-digit', hour12: false,
    })
    setT(fmt())
    const id = setInterval(() => setT(fmt()), 15000)
    return () => clearInterval(id)
  }, [])
  return <span>Melbourne {t}</span>
}

export default function HomeMinimal() {
  const [videos, setVideos] = useState<HomeVideo[]>([])
  const [tagline, setTagline] = useState('Generative & 3D Motion')
  // Over the opening film the header is white on the picture; past it, it
  // turns black on a plain white strip (full width, no tile).
  const [pastHero, setPastHero] = useState(false)
  useEffect(() => {
    const on = () => setPastHero(window.scrollY > window.innerHeight - 90)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])

  useEffect(() => {
    fetch('/api/pages')
      .then(r => r.json())
      .then(data => {
        const pages = data.pages || data
        const d = pages['home-page'] || {}
        if (Array.isArray(d.videos)) setVideos((d.videos as HomeVideo[]).filter(v => !v.hidden && v.src))
        const sub = pages['info-popup']?.subtitle
        if (typeof sub === 'string' && sub.trim()) setTagline(sub)
      })
      .catch(() => {})
  }, [])

  const [hero, ...rest] = videos
  // Rhythm after the hero: pair, full, pair, full …
  const blocks = useMemo(() => {
    const out: Array<{ kind: 'pair'; items: HomeVideo[] } | { kind: 'full'; item: HomeVideo }> = []
    let i = 0
    while (i < rest.length) {
      if (out.length % 2 === 0 && i + 1 < rest.length) { out.push({ kind: 'pair', items: [rest[i], rest[i + 1]] }); i += 2 }
      else { out.push({ kind: 'full', item: rest[i] }); i += 1 }
    }
    return out
  }, [rest])

  return (
    <main className="bg-white text-black min-h-screen">
      {/* Header: no tile. White on the opening film, black on white after. */}
      <header
        className="fixed top-0 inset-x-0 z-50 px-5 md:px-8 pt-5 pb-4 grid grid-cols-[1fr_auto_1fr] items-start pointer-events-none"
        style={{
          color: pastHero ? '#000' : '#fff',
          background: pastHero ? 'rgba(255,255,255,1)' : 'rgba(255,255,255,0)',
          textShadow: pastHero ? 'none' : '0 1px 10px rgba(0,0,0,0.25)',
          transition: 'color 0.35s ease, background 0.35s ease',
        }}
      >
        <nav className="flex gap-5 text-[11px] uppercase tracking-[0.06em] pointer-events-auto" style={{ fontFamily: MONO }}>
          <Link href="/indexx" className="hover:opacity-60 transition-opacity">Index</Link>
          <Link href="/misc" className="hover:opacity-60 transition-opacity">Misc</Link>
        </nav>
        <Link href="/home-minimal" className="flex flex-col items-center pointer-events-auto" aria-label="XOXO, home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={XOXO_LOGO_URL} alt="XOXO" className="block w-[92px] md:w-[108px]" style={{ filter: pastHero ? 'none' : 'invert(1) drop-shadow(0 1px 8px rgba(0,0,0,0.25))', transition: 'filter 0.35s ease' }} />
          <span className="mt-2 text-[11px] tracking-[0.02em]" style={{ fontFamily: MONO }}>{tagline}.</span>
        </Link>
        <div className="justify-self-end text-[11px] uppercase tracking-[0.06em]" style={{ fontFamily: MONO }}>
          <MelbourneTime />
        </div>
      </header>

      {/* Hero: one film, full bleed, nothing on it but the header. */}
      <section className="relative h-[100svh] w-full overflow-hidden bg-black">
        {hero && <Film src={hero.src} eager />}
        {hero && (
          <p className="absolute bottom-5 left-5 md:left-8 text-white text-[11px] uppercase tracking-[0.04em]" style={{ fontFamily: MONO, textShadow: '0 1px 10px rgba(0,0,0,0.3)' }}>
            {hero.projectSlug
              ? <Link href={`/work/${hero.projectSlug}`} className="underline underline-offset-[3px] decoration-[0.5px] hover:opacity-60">{hero.title || hero.label}</Link>
              : (hero.title || hero.label)}
          </p>
        )}
      </section>

      {/* The stack. */}
      <div className="py-[12vh] flex flex-col gap-[14vh]">
        {blocks.map((b, bi) =>
          b.kind === 'pair' ? (
            <section key={bi} className="grid grid-cols-1 md:grid-cols-2 gap-y-[10vh] md:gap-x-[6vw] px-0 md:px-0">
              {b.items.map((v, k) => (
                <figure key={v.src} className={k === 0 ? 'md:pr-0' : 'md:pl-0'}>
                  <div className="aspect-[4/5] overflow-hidden bg-neutral-100"><Film src={v.src} /></div>
                  <Caption v={v} />
                </figure>
              ))}
            </section>
          ) : (
            <figure key={bi} className="w-full">
              <div className="aspect-[16/9] overflow-hidden bg-neutral-100"><Film src={b.item.src} /></div>
              <Caption v={b.item} />
            </figure>
          )
        )}
      </div>

      <footer className="pb-12 pt-6 flex flex-col items-center gap-3 text-[11px] uppercase tracking-[0.04em]" style={{ fontFamily: MONO }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={XOXO_LOGO_URL} alt="" className="w-[64px] opacity-90" />
        <span className="opacity-50">© {new Date().getFullYear()} Jordan Carter</span>
      </footer>
    </main>
  )
}
