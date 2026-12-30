'use client'

import Link from 'next/link'
import { applyLogoScales, readLogoScales, scaled, LOGO_SCALE_PAGE } from '@/lib/logoScale'
import { RESERVED } from '@/lib/projectUrl'
import { usePathname } from 'next/navigation'
import { useState, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useDarkMode } from '@/contexts/DarkModeContext'
import { XOXO_LOGO_URL } from '@/lib/xoxoLogoUrl'

const navItems: { href: string; label: string; description?: string; xuoxe?: boolean }[] = [
  { href: '/indexx', label: 'Index' },
  {
    href: '/misc',
    label: 'Misc',
    description: 'A collection of images from projects, experiments and stills — in no particular order.',
  },
  {
    href: 'https://xuoxe.com',
    label: 'XUOXE',
    xuoxe: true,
  },
]

function XuoxeMark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="-235 -235 470 470" aria-hidden="true" focusable="false">
      <path d="M101,61L140,61A61,61,0,0,0,140,-61L101,-61A40,40,0,0,1,61,-101L61,-140A61,61,0,0,0,-61,-140L-61,-101A40,40,0,0,1,-101,-61L-140,-61A61,61,0,0,0,-140,61L-101,61A40,40,0,0,1,-61,101L-61,140A61,61,0,0,0,61,140L61,101A40,40,0,0,1,101,61Z" transform="rotate(45)" fill="currentColor" />
    </svg>
  )
}

export default function Navigation() {
  const pathname = usePathname()
  const [mobileOpen, setMobileOpen] = useState(false)
  const { dark, setDark, fg } = useDarkMode()
  // Minimal home header: black or white ink, whichever reads over the video.
  const headerInk = useAdaptiveInk(pathname === '/')
  // Has the page (or a scrolling panel in it, like Misc's galleries) moved?
  const { any: pageScrolled, win: windowScrolled } = usePageScrolled(pathname)
  // Tooltip hover — keyed by href. Only one nav item can be hovered at a
  // time, so a single string-or-null state covers Misc + Play (and any
  // future nav item that supplies a `description`).
  const [indexHover, setIndexHover] = useState(false)
  const [tipHover, setTipHover] = useState<string | null>(null)
  const handleTipEnter = (href: string) => setTipHover(href)
  // Header minimize state. Only available on the home page. When true, the
  // header slides off-screen and a small floating pill in the top-center
  // restores it on click.
  const [headerMinimized, setHeaderMinimized] = useState(false)
  const [showInfo, setShowInfo] = useState(false)
  const [infoDismissable, setInfoDismissable] = useState(false)
  const [infoData, setInfoData] = useState<Record<string, string>>({})
  // Info popup → "More" expand state. Clicking More extends the popup down
  // and reveals the client list. Resets to collapsed whenever the popup closes.
  const [infoExpanded, setInfoExpanded] = useState(false)
  const [clientList, setClientList] = useState<string[]>([])

  // Load info popup data + client list from API
  useEffect(() => {
    // Skip on the passcode gate (no cookie there → middleware would redirect
    // the fetch back to /gate, returning HTML the JSON parser chokes on).
    // After auth, the path changes off /gate and this effect re-runs.
    if (pathname === '/gate') return
    // Don't re-fetch once we have the data
    if (Object.keys(infoData).length > 0 && clientList.length > 0) return

    fetch('/api/pages')
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (!data) return
        if (data.pages?.['info-popup']) setInfoData(data.pages['info-popup'])
        // Published as CSS variables rather than held in state: the
        // loader paints on surfaces this component never renders on.
        applyLogoScales(readLogoScales(data.pages?.[LOGO_SCALE_PAGE]))
        const raw = data.pages?.['info-page']?.logoOrder
        if (typeof raw === 'string') {
          try {
            const parsed = JSON.parse(raw)
            if (Array.isArray(parsed)) setClientList(parsed)
          } catch {}
        }
      })
      .catch(() => {})
  }, [pathname, infoData, clientList.length])
  // Increment the local-storage visit counter on every mount. The counter
  // value isn't displayed anywhere yet, but the increment keeps the data fresh
  // for any future "Nth visit" features.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const stored = parseInt(localStorage.getItem('jc-visits') || '0', 10)
    localStorage.setItem('jc-visits', String(stored + 1))
  }, [])
  const isArchive = pathname === '/indexx'
  const isWork = pathname === '/'
  // A project page is now /nike as well as the older /work/<slug>. This
  // decides which header the page gets — the light one that sits on a
  // pale page, or the blend-mode one meant for full-bleed video — so
  // when it stopped recognising brand URLs the header fell to the wrong
  // variant: the wordmark dropped to its text fallback and the dropdowns
  // rendered in difference blend over a light page, which is what made
  // them look transparent and broken.
  //
  // Any single segment that is not a real route is a project. RESERVED
  // is the same list the router uses, so the two cannot drift.
  const segs = pathname.split('/').filter(Boolean)
  const isProjectPage =
    (pathname.startsWith('/work/') && pathname !== '/work') ||
    (segs.length === 1 && !RESERVED.has(segs[0]))
  const isExperiments = pathname === '/misc'
  const isPlay = pathname === '/play'
  const isWhitePage = isArchive || isWork || isExperiments || isProjectPage || isPlay

  // Reset Info popup's expanded state whenever it closes
  useEffect(() => {
    if (!showInfo) setInfoExpanded(false)
  }, [showInfo])

  // ESC key closes the Info popup. Listener is only active while the popup
  // is open + dismissable, then cleaned up on close.
  useEffect(() => {
    if (!showInfo || !infoDismissable) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowInfo(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [showInfo, infoDismissable])

  // Pages where the minimize affordance is available — currently home and
  // /misc. On any other page, auto-restore so a visitor who minimized
  // somewhere supported then navigated away doesn't land with no header.
  const canMinimize = isWork || isExperiments
  useEffect(() => {
    if (!canMinimize && headerMinimized) setHeaderMinimized(false)
  }, [canMinimize, headerMinimized])

  // No header on the passcode gate — clean, focused screen. (Check is here at
  // the very end so all hooks above always run, preserving React's rules of hooks.)
  // Same for the private Motion Dailies portal: it's an internal tool with its
  // own sticky header, and the public nav would both overlap it and offer
  // links that make no sense from inside a review session.
  if (pathname === '/gate') return null
  if (pathname === '/dailies' || pathname.startsWith('/dailies/')) return null
  // The logo tuner is a full-screen tool behind its own password —
  // the site chrome has nothing to offer it.
  if (pathname === '/logo') return null

  // Home page header: quiet, no tile — a
  // centred wordmark, mono links, and the same info popup as everywhere.
  const isMinimalHome = pathname === '/'
  const MONO = "ui-monospace, 'SF Mono', 'JetBrains Mono', Menlo, monospace"
  const openInfo = () => { setShowInfo(true); setInfoDismissable(false); setTimeout(() => setInfoDismissable(true), 300) }

  return (
    <>
      {isWhitePage ? (
        // One header language across the site, taken from the home page:
        // no tile, Info on the left, the wordmark centred, mono links on
        // the right with the hover drop. Home floats it over the video
        // with adaptive ink; Index, Misc and project pages sit it on the
        // page colour so lists scroll cleanly beneath it.
        <header
          className={`fixed top-0 inset-x-0 px-5 md:px-8 pt-5 grid grid-cols-[1fr_auto_1fr] items-start ${isMinimalHome ? 'pointer-events-none' : 'pb-4'}`}
          style={isMinimalHome ? {
            zIndex: 10000,
            color: headerInk === 'black' ? '#000' : '#fff',
            textShadow: headerInk === 'black' ? '0 1px 10px rgba(255,255,255,0.25)' : '0 1px 10px rgba(0,0,0,0.3)',
            transition: 'color 0.12s ease-out, text-shadow 0.12s ease-out',
          } : {
            zIndex: 10000,
            color: fg,
          }}
        >
          {/* The header's ground, on its own layer so it can fade. At rest
              it is the page's solid colour (Index white/black, Misc
              white/off-black, project pages warm off-white/off-black). Once
              anything scrolls it turns to light frosted glass and reaches a
              hair below the header with a ~4px fade, so the edge is just
              softened rather than a hard line. */}
          {/* Not on Misc: there each gallery bar's glass reaches up through
              the header area above its own panel, so header and bar are one
              continuous piece of glass rather than two that meet at a seam. */}
          {/* …except when the window itself has scrolled (down to Misc's
              footer): the panels then ride up under the header, so it needs
              its own glass again. */}
          {!isMinimalHome && (!isExperiments || windowScrolled) && (
            <span
              aria-hidden
              className="absolute inset-x-0 top-0 pointer-events-none"
              style={{
                zIndex: -1,
                bottom: pageScrolled ? -2 : 0,
                background: `rgba(${isProjectPage
                  ? (dark ? '10,10,10' : '245,245,240')
                  : dark ? (isExperiments ? '10,10,10' : '0,0,0') : '255,255,255'},${pageScrolled ? 0.5 : 1})`,
                backdropFilter: pageScrolled ? 'blur(18px) saturate(1.5)' : 'none',
                WebkitBackdropFilter: pageScrolled ? 'blur(18px) saturate(1.5)' : 'none',
                WebkitMaskImage: pageScrolled ? 'linear-gradient(to bottom, #000 calc(100% - 4px), transparent 100%)' : 'none',
                maskImage: pageScrolled ? 'linear-gradient(to bottom, #000 calc(100% - 4px), transparent 100%)' : 'none',
                transition: 'background-color 0.25s ease-out',
              }}
            />
          )}
          {/* Left: Info, opening the usual info popup; off home, the
              light/dark switch sits beside it as a word, not a disc. */}
          <div className="flex gap-6 text-[11px] uppercase tracking-[0.06em] pointer-events-auto" style={{ fontFamily: MONO }}>
            <DropLink label="Info" onClick={openInfo} />
            {!isMinimalHome && (
              <DropLink label={dark ? 'Light' : 'Dark'} onClick={() => setDark(!dark)} dim />
            )}
          </div>
          <Link href="/" className="pointer-events-auto hover:opacity-80 transition-opacity" aria-label="XOXO, home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={XOXO_LOGO_URL} alt="XOXO" className="block w-[106px] md:w-[124px]"
              style={{
                filter: isMinimalHome
                  ? (headerInk === 'black'
                    ? 'drop-shadow(0 1px 8px rgba(255,255,255,0.25))'
                    : 'invert(1) drop-shadow(0 1px 8px rgba(0,0,0,0.25))')
                  : (dark ? 'invert(1)' : 'none'),
                transition: 'filter 0.12s ease-out',
              }} />
          </Link>
          {/* Right: Index and Misc, with the site's hover drop. Off home,
              the page you're on reads solid and the other one dimmed. */}
          <nav className="justify-self-end hidden md:flex gap-6 text-[11px] uppercase tracking-[0.06em] pointer-events-auto" style={{ fontFamily: MONO }}>
            <DropLink href="/indexx" label="Index" dim={!isMinimalHome && !isArchive} />
            <DropLink href="/misc" label="Misc" dim={!isMinimalHome && !isExperiments} />
          </nav>
          {/* Phones / narrow windows: the same links behind a menu. */}
          <button
            className="justify-self-end flex md:hidden relative pointer-events-auto pt-1"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label="Toggle menu"
          >
            <div className="flex flex-col gap-1.5">
              <motion.span animate={mobileOpen ? { rotate: 45, y: 6 } : { rotate: 0, y: 0 }} className="block w-5 h-[1.5px] bg-current" />
              <motion.span animate={mobileOpen ? { opacity: 0 } : { opacity: 1 }} className="block w-5 h-[1.5px] bg-current" />
              <motion.span animate={mobileOpen ? { rotate: -45, y: -6 } : { rotate: 0, y: 0 }} className="block w-5 h-[1.5px] bg-current" />
            </div>
          </button>
        </header>
      ) : (
      <motion.header
        animate={{
          y: headerMinimized ? '-130%' : '0%',
          opacity: headerMinimized ? 0 : 1,
        }}
        transition={{ duration: 0.55, ease: [0.32, 0.72, 0, 1] }}
        className={`fixed left-0 right-0 px-6 py-4 md:px-10 md:py-5 ${isWhitePage ? 'archive-nav top-2 mx-2' : 'mix-blend-difference top-0'}`}
        style={{ zIndex: 10000 }}
      >
        {/* Centered cluster — toggles on top, minimize control underneath.
            items-start, not items-center: the dash must sit directly under
            the INFO button (always the row's first 30px slot), not under
            the midpoint of however many toggles the page happens to show —
            with two buttons a centered dash lands 25px off the ⓘ. */}
        {isWhitePage && (
          <div className="hidden md:flex flex-col items-start gap-2 absolute top-6" style={{ left: '50%', transform: 'translateX(-50%)' }}>
          <div id="archive-toggle-mount" className="flex items-center justify-center gap-5">
            {/* Info button — classic circled i. Always first / leftmost.
                Matches the Index/Misc/Play nav-link opacity scale (50% → 70% on hover). */}
            <button
              onClick={(e) => { e.stopPropagation(); setShowInfo(true); setInfoDismissable(false); setTimeout(() => setInfoDismissable(true), 300) }}
              className="flex items-center justify-center rounded-full flex-shrink-0 opacity-50 hover:opacity-70 hover:scale-110"
              style={{
                width: '30px',
                height: '30px',
                border: `1.5px solid ${fg}`,
                color: fg,
                fontSize: '16px',
                lineHeight: 1,
                fontStyle: 'italic',
                fontFamily: 'Georgia, "Times New Roman", serif',
                fontWeight: 400,
                transition: 'transform 0.22s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.18s ease-out',
              }}
              aria-label="About"
            >
              i
            </button>

            {/* Dark mode toggle — Index + Misc + every featured project page.
                Outer ring + inner filled disc with a 3px gap. Matches the
                nav-link opacity scale (50% → 70% on hover). */}
            {(isArchive || isExperiments || isProjectPage || isPlay) && (
              <button
                onClick={() => setDark(!dark)}
                className="rounded-full flex-shrink-0 opacity-50 hover:opacity-70 hover:scale-110 flex items-center justify-center"
                style={{
                  width: '30px',
                  height: '30px',
                  border: `1.5px solid ${fg}`,
                  background: 'transparent',
                  padding: '3px',
                  cursor: 'pointer',
                  transition: 'transform 0.22s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.18s ease-out',
                }}
                aria-label="Toggle light/dark mode"
              >
                <span
                  className="block w-full h-full rounded-full"
                  style={{ background: fg }}
                />
              </button>
            )}

          </div>
          {/* Minimize control — home + /misc. Sits below the info/audio
              cluster. Just a dash line, no circle. */}
          {canMinimize && (
            <button
              onClick={() => setHeaderMinimized(true)}
              aria-label="Minimize header"
              className="flex items-center justify-center flex-shrink-0 opacity-50 hover:opacity-70 hover:scale-110"
              style={{
                width: '30px',
                height: '20px',
                background: 'transparent',
                border: 'none',
                padding: 0,
                transition: 'transform 0.22s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.18s ease-out',
              }}
            >
              <span
                className="block rounded-full"
                style={{ width: '14px', height: '1.5px', background: fg }}
              />
            </button>
          )}
          </div>
        )}

        <div className="flex items-start justify-between">
          {/* Left: Name */}
          {isWhitePage ? (
            <Link
              href="/"
              className="hover:opacity-70 hover:scale-105 inline-block origin-left"
              style={{ transition: 'transform 0.22s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.18s ease-out' }}
            >
              {/* XOXO wordmark. Sized by height, clamped so it tracks the
                  viewport, aspect ratio left to the SVG. Inverts to a light
                  fill in dark mode.

                  These numbers ARE the size — not a trim waiting to be
                  reconsidered. They were reached by taking a tenth off the
                  previous mark, which the wider new one needed, and that is
                  now simply what the header logo is. The admin dial reads
                  1.00 here, so anything set there reads as a change from
                  this rather than from something nobody can see. */}
              <img
                src={XOXO_LOGO_URL}
                alt="xoxo studio"
                className="block w-auto"
                style={{
                  height: scaled('clamp(1.26rem, 2.7vw, 2.16rem)', 'header'),
                  filter: dark ? 'invert(1)' : 'none',
                }}
              />
            </Link>
          ) : (
            <Link
              href="/"
              className="hover:opacity-70 hover:scale-105 text-white origin-left inline-block"
              style={{ transition: 'transform 0.22s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.18s ease-out' }}
            >
              <span className="text-sm font-black tracking-wider uppercase block">
                JC©
              </span>
              <span className="text-[8px] tracking-[0.1em] uppercase block leading-tight mt-0.5 text-white opacity-50">
                An independent design &amp;<br />
                motion studio focused on<br />
                typographic experimentation.
              </span>
            </Link>
          )}

          {/* Right: nav + blurb */}
          <div className={`${isWhitePage ? 'flex flex-col items-end' : ''}`}>
            {/* Desktop nav */}
            <nav className={`hidden md:flex items-center gap-8 ${isWhitePage ? '' : 'text-white'}`}>
              {navItems.map((item) => (
                item.xuoxe ? (
                  <a key={item.href} href={item.href} target="_blank" rel="noopener noreferrer" aria-label="XUOXE (opens in a new tab)" title="XUOXE"
                    className="inline-flex items-center justify-center opacity-50 hover:opacity-100 hover:scale-110 transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4">
                    <XuoxeMark />
                  </a>
                ) : item.href === '/indexx' ? (
                  // Hover drops the label and leaves a small line at its old
                  // spot (same motion as Misc), but opens no menu.
                  <div
                    key={item.href}
                    className="relative"
                    style={{ zIndex: 10000 }}
                    onMouseEnter={() => setIndexHover(true)}
                    onMouseLeave={() => setIndexHover(false)}
                  >
                    <Link
                      href={item.href}
                      className={`text-sm font-bold uppercase tracking-wider inline-block ${
                        pathname.startsWith(item.href) ? 'opacity-100' : 'opacity-50'
                      }`}
                      style={{
                        position: 'relative',
                        zIndex: 10000,
                        transition: 'transform 0.32s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.22s ease-out',
                        transform: indexHover ? 'translateY(22px) scale(1.1)' : 'translateY(0) scale(1)',
                        opacity: indexHover ? 0.85 : (pathname.startsWith(item.href) ? 1 : 0.5),
                      }}
                    >
                      {item.label}
                    </Link>
                    <AnimatePresence>
                      {indexHover && (
                        <motion.div
                          initial={{ opacity: 0, scaleY: 0 }}
                          animate={{ opacity: 0.55, scaleY: 1 }}
                          exit={{ opacity: 0, scaleY: 0 }}
                          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                          style={{
                            position: 'absolute',
                            top: 2,
                            left: '50%',
                            marginLeft: -1,
                            width: 2,
                            height: 12,
                            borderRadius: 1,
                            background: 'currentColor',
                            transformOrigin: 'center',
                            zIndex: 10001,
                            pointerEvents: 'none',
                          }}
                          aria-hidden="true"
                        />
                      )}
                    </AnimatePresence>
                    {/* Click target spanning the line, the gap and the
                        dropped label, so a click anywhere in that band lands. */}
                    {indexHover && (
                      <Link
                        href={item.href}
                        aria-label={item.label}
                        style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 44, zIndex: 10002 }}
                      />
                    )}
                  </div>
                ) : item.description ? (
                  // Items with a description (Misc, Play) get the same
                  // "drop down" hover motion as INDEX: the label slides
                  // down + scales up while a small description tooltip
                  // animates open beneath. Bridge div fills the visual
                  // gap so the cursor can travel into the tooltip
                  // without exiting the hover region.
                  <div
                    key={item.href}
                    className="relative"
                    style={{ zIndex: 10000 }}
                    onMouseEnter={() => handleTipEnter(item.href)}
                    onMouseLeave={() => setTipHover(null)}
                  >
                    <Link
                      href={item.href}
                      className={`text-sm font-bold uppercase tracking-wider inline-block ${
                        pathname.startsWith(item.href) ? 'opacity-100' : 'opacity-50'
                      }`}
                      style={{
                        position: 'relative',
                        zIndex: 10000,
                        transition: 'transform 0.32s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.22s ease-out',
                        transform: tipHover === item.href ? 'translateY(22px) scale(1.1)' : 'translateY(0) scale(1)',
                        opacity: tipHover === item.href
                          ? 0.85
                          : (pathname.startsWith(item.href) ? 1 : 0.5),
                      }}
                    >
                      {item.label}
                    </Link>
                    {/* Click-affordance line — visible only while hovered.
                        Sits at the title's ORIGINAL top position (where it
                        sat before translateY(22px)) so the user can still
                        click the link without chasing the dropped label. */}
                    <AnimatePresence>
                      {tipHover === item.href && (
                        <motion.div
                          initial={{ opacity: 0, scaleY: 0 }}
                          animate={{ opacity: 0.55, scaleY: 1 }}
                          exit={{ opacity: 0, scaleY: 0 }}
                          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                          style={{
                            position: 'absolute',
                            top: 2,
                            left: '50%',
                            marginLeft: -1,
                            width: 2,
                            height: 12,
                            borderRadius: 1,
                            background: 'currentColor',
                            transformOrigin: 'center',
                            zIndex: 10001,
                            pointerEvents: 'none',
                          }}
                          aria-hidden="true"
                        />
                      )}
                    </AnimatePresence>
                    {tipHover === item.href && (
                      <Link
                        href={item.href}
                        aria-label={item.label}
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          right: 0,
                          // Tall enough to span the affordance line, the gap
                          // beneath it AND the dropped (translateY 22px) label —
                          // clicks used to die in the band between them.
                          height: 44,
                          zIndex: 10002,
                        }}
                      />
                    )}
                  </div>
                ) : (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`text-sm font-bold uppercase tracking-wider hover:opacity-70 hover:scale-110 inline-block ${
                      pathname.startsWith(item.href) ? 'opacity-100' : 'opacity-50'
                    }`}
                    style={{ transition: 'transform 0.22s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.18s ease-out' }}
                  >
                    {item.label}
                  </Link>
                )
              ))}
            </nav>


            {/* Mobile hamburger — visible below md, hidden on desktop */}
            <button
              className={`flex md:hidden z-50 relative ${isWhitePage ? '' : 'text-white'}`}
              onClick={() => setMobileOpen(!mobileOpen)}
              aria-label="Toggle menu"
            >
              <div className="flex flex-col gap-1.5">
                <motion.span
                  animate={mobileOpen ? { rotate: 45, y: 6 } : { rotate: 0, y: 0 }}
                  className={`block w-6 h-0.5 ${isWhitePage ? 'bg-current' : 'bg-white'}`}
                />
                <motion.span
                  animate={mobileOpen ? { opacity: 0 } : { opacity: 1 }}
                  className={`block w-6 h-0.5 ${isWhitePage ? 'bg-current' : 'bg-white'}`}
                />
                <motion.span
                  animate={mobileOpen ? { rotate: -45, y: -6 } : { rotate: 0, y: 0 }}
                  className={`block w-6 h-0.5 ${isWhitePage ? 'bg-current' : 'bg-white'}`}
                />
              </div>
            </button>
          </div>
        </div>

      </motion.header>
      )}

      {/* Floating "+" pill — appears at the TOP CENTER when the header is minimized.
          Wrapped in a flex-center row so the centering is independent of the
          motion.button's own animated transform (y / scale). */}
      <AnimatePresence>
        {headerMinimized && (
          <div
            className="fixed top-3 left-0 right-0 flex justify-center pointer-events-none"
            style={{ zIndex: 10001 }}
          >
            <motion.button
              initial={{ opacity: 0, y: -10, scale: 0.85 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.85 }}
              transition={{ duration: 0.4, ease: [0.32, 0.72, 0, 1] }}
              onClick={() => setHeaderMinimized(false)}
              aria-label="Restore header"
              className="pointer-events-auto w-9 h-9 flex items-center justify-center hover:scale-110 transition-transform cursor-pointer"
              style={{
                background: 'transparent',
                border: 'none',
                padding: 0,
              }}
            >
              {/* Hamburger icon — `mix-blend-mode: difference` paints the white bars
                  as the inverse of whatever's behind, so they read on any background
                  without needing a pill / glass backing. */}
              <span
                className="flex flex-col items-center justify-center gap-[4px]"
                style={{ mixBlendMode: 'difference' }}
              >
                <span className="block w-[20px] h-[2px] rounded-full bg-white" />
                <span className="block w-[20px] h-[2px] rounded-full bg-white" />
                <span className="block w-[20px] h-[2px] rounded-full bg-white" />
              </span>
            </motion.button>
          </div>
        )}
      </AnimatePresence>

      {/* Mobile overlay */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-40 bg-[var(--background)] flex flex-col items-center justify-center gap-8"
          >
            {navItems.map((item, i) => (
              <motion.div
                key={item.href}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.05 }}
              >
                {item.xuoxe ? (
                  <a href={item.href} target="_blank" rel="noopener noreferrer" aria-label="XUOXE (opens in a new tab)" onClick={() => setMobileOpen(false)} className="inline-flex items-center justify-center">
                    <XuoxeMark size={44} />
                  </a>
                ) : (
                  <Link href={item.href} onClick={() => setMobileOpen(false)} className="text-3xl font-bold tracking-wide">
                    {item.label}
                  </Link>
                )}
              </motion.div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
      {/* Info popup */}
      <AnimatePresence>
        {showInfo && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => { if (infoDismissable) setShowInfo(false) }}
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 10000,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              backdropFilter: 'blur(20px)',
              WebkitBackdropFilter: 'blur(20px)',
              background: 'rgba(0,0,0,0.3)',
              cursor: 'pointer',
              padding: '2rem',
            }}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              transition={{ duration: 0.25, ease: [0.34, 1.56, 0.64, 1] }}
              onClick={(e) => e.stopPropagation()}
              style={{ maxWidth: '680px', width: '100%', cursor: 'default', padding: '0 2rem' }}
            >
              {/* Top row — location | time + email */}
              <div className="flex justify-between items-start mb-3" style={{ color: 'rgba(255,255,255,0.5)' }}>
                <div className="flex items-center gap-2 text-[9px] tracking-[0.12em] uppercase">
                  <span>{infoData.location || 'Melbourne, Aus'}</span>
                  <span style={{ color: 'rgba(255,255,255,0.2)' }}>|</span>
                  <span className="font-mono">{new Date().toLocaleTimeString('en-AU', { timeZone: 'Australia/Melbourne', hour: '2-digit', minute: '2-digit', hour12: false })}</span>
                </div>
                <p className="text-[9px] tracking-[0.12em]">{infoData.email || 'carterjordan75@gmail.com'}</p>
              </div>

              {/* Experimental type — small label */}
              <p
                className="text-center text-[9px] tracking-[0.2em] uppercase font-bold mb-2"
                style={{ color: 'rgba(255,255,255,0.5)' }}
              >
                {infoData.subtitle || 'Generative & 3D Motion'}
              </p>

              {/* Large name — experimental mixed weights */}
              <div className="text-center mb-2" style={{ color: '#ffffff' }}>
                <span className="font-light text-[clamp(1.8rem,5.5vw,3.8rem)] leading-[1] tracking-[-0.01em]">(</span>
                <span className="font-black text-[clamp(2rem,6vw,4.2rem)] leading-[1] tracking-[-0.02em] uppercase">Jordan</span>
                <span className="font-extralight text-[clamp(1.2rem,3.5vw,2.4rem)] leading-[1] tracking-[0.1em] uppercase" style={{ color: 'rgba(255,255,255,0.6)' }}>&apos;</span>
                <span className="font-black text-[clamp(2rem,6vw,4.2rem)] leading-[1] tracking-[-0.02em] uppercase">Carter</span>
                <span className="font-light text-[clamp(1.8rem,5.5vw,3.8rem)] leading-[1] tracking-[-0.01em]">)</span>
              </div>

              {/* XOXO wordmark — same file as the top-left, inverted to white
                  for the dark popup ground. As in the header, these sizes are
                  the baseline the admin dial's 1.00 refers to. */}
              <div className="flex flex-col items-center mb-5 mt-1">
                <img
                  src={XOXO_LOGO_URL}
                  alt="XOXO"
                  className="block w-auto"
                  style={{
                    height: scaled('clamp(2.16rem, 4.95vw, 3.24rem)', 'popup'),
                    filter: 'invert(1)',
                  }}
                />
              </div>

              {/* Blurb — centred, experimental */}
              <p
                className="text-center text-[9px] leading-[1.7] tracking-[0.06em] uppercase font-bold max-w-[420px] mx-auto mb-5"
                style={{ color: 'rgba(255,255,255,0.45)' }}
              >
                {infoData.blurb || 'A multidisciplinary creative working at the intersection of technology and craft. Building visual systems that feel alive, intentional, and unmistakably human.'}
              </p>

              {/* More button — pill toggle. Expands the popup down to reveal
                  the client list. Click again (now "Less") to collapse. */}
              <div className="flex justify-center mb-5">
                <button
                  onClick={() => setInfoExpanded(v => !v)}
                  className="px-5 py-1.5 rounded-full text-[8px] uppercase tracking-[0.15em] font-bold transition-all duration-200 hover:scale-105 active:scale-95"
                  style={{
                    border: '1px solid rgba(255,255,255,0.25)',
                    color: 'rgba(255,255,255,0.7)',
                    background: 'rgba(255,255,255,0.05)',
                  }}
                >
                  {infoExpanded ? 'Less' : 'More'}
                </button>
              </div>

              {/* Expandable client list — slides down when "More" is clicked.
                  Uses height: auto via AnimatePresence so the popup grows down
                  smoothly. The list is taken from info-page.logoOrder. */}
              <AnimatePresence initial={false}>
                {infoExpanded && clientList.length > 0 && (
                  <motion.div
                    key="client-list"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                    className="overflow-hidden"
                  >
                    <div className="pt-1 pb-4">
                      <p
                        className="text-[7px] uppercase tracking-[0.22em] font-bold text-center mb-3"
                        style={{ color: 'rgba(255,255,255,0.4)' }}
                      >
                        Selected Clients
                      </p>
                      {(() => {
                        // Clients hidden from the popup's Selected Clients list.
                        const HIDDEN = new Set(['MERRELL', 'UMG', 'HUMANRACE', 'FENTY', 'SAMSUNG', 'META'])
                        const visibleClients = clientList.filter(c => !HIDDEN.has(c.toUpperCase()))
                        return (
                          <div className="flex flex-wrap justify-center items-center gap-x-3 gap-y-2 max-w-[560px] mx-auto">
                            {visibleClients.map((client, i) => (
                              <span
                                key={`${client}-${i}`}
                                className="text-[10px] uppercase tracking-[0.18em] font-medium inline-flex items-center"
                                style={{ color: 'rgba(255,255,255,0.7)' }}
                              >
                                {client}
                                {i < visibleClients.length - 1 && (
                                  <span
                                    aria-hidden
                                    className="ml-3"
                                    style={{ color: 'rgba(255,255,255,0.3)' }}
                                  >·</span>
                                )}
                              </span>
                            ))}
                          </div>
                        )
                      })()}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Bottom row — Meta + copyright */}
              <div className="flex justify-between items-center" style={{ color: 'rgba(255,255,255,0.5)', borderTop: '1px solid rgba(255,255,255,0.12)', paddingTop: '0.75rem' }}>
                <div className="flex items-center gap-2">
                  <p className="text-[9px] tracking-[0.1em] uppercase">Currently working at</p>
                  <span className="font-black text-[11px] tracking-[0.08em] uppercase" style={{ color: '#ffffff' }}>{infoData.currentlyAt || 'META'}</span>
                </div>
                <p className="text-[9px] tracking-[0.1em] uppercase" style={{ color: 'rgba(255,255,255,0.35)' }}>2026©</p>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}

/**
 * Nav link with the header's hover drop: the label slides down and grows
 * a touch, and a short line marks where it was. A click target spans the
 * whole band so the link still lands wherever the cursor is.
 */
function DropLink({ href, label, onClick, dim }: { href?: string; label: string; onClick?: () => void; dim?: boolean }) {
  const [hover, setHover] = useState(false)
  return (
    <div className="relative" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <span
        className="inline-block"
        style={{
          position: 'relative',
          transition: 'transform 0.32s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.22s ease-out',
          transform: hover ? 'translateY(18px) scale(1.1)' : 'translateY(0) scale(1)',
          opacity: hover ? 0.9 : dim ? 0.45 : 1,
        }}
      >
        {label}
      </span>
      <AnimatePresence>
        {hover && (
          <motion.div
            initial={{ opacity: 0, scaleY: 0 }}
            animate={{ opacity: 0.6, scaleY: 1 }}
            exit={{ opacity: 0, scaleY: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            style={{ position: 'absolute', top: 1, left: '50%', marginLeft: -1, width: 2, height: 10, borderRadius: 1, background: 'currentColor', pointerEvents: 'none' }}
            aria-hidden="true"
          />
        )}
      </AnimatePresence>
      {/* One click target over the label's whole travel — a link, or a
          button for Info. Present always so keyboard users can reach it. */}
      {href ? (
        <Link href={href} aria-label={label} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: hover ? 36 : '100%' }} />
      ) : (
        <button type="button" aria-label={label} onClick={(e) => { e.stopPropagation(); onClick?.() }}
          style={{ position: 'absolute', top: 0, left: 0, right: 0, height: hover ? 36 : '100%', background: 'transparent', border: 0, padding: 0, cursor: 'pointer' }} />
      )}
    </div>
  )
}

/**
 * Black or white, whichever reads best over the home video currently
 * behind the header. A few times a second it draws the top strip of the
 * on-screen video into a tiny canvas and averages its brightness; light
 * footage gets black ink, dark footage white. Two thresholds (hysteresis)
 * keep it from flickering on mid-tone frames. If a frame can't be read,
 * it stays as it is.
 */
function useAdaptiveInk(enabled: boolean): 'white' | 'black' {
  const [ink, setInk] = useState<'white' | 'black'>('white')
  useEffect(() => {
    if (!enabled) return
    const canvas = document.createElement('canvas')
    canvas.width = 64
    canvas.height = 36
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return
    let current: 'white' | 'black' = 'white'
    const tick = () => {
      const probeY = 40 // the header's text line
      const vids = Array.from(document.querySelectorAll<HTMLVideoElement>('video[data-home-video]'))
      const v = vids.find((el) => {
        const r = el.getBoundingClientRect()
        return r.top <= probeY && r.bottom >= probeY && el.readyState >= 2
      })
      if (!v || !v.videoWidth) return
      try {
        // Reproduce object-cover: scale the frame to fill the element,
        // then sample only the part under the header (top ~90px).
        const r = v.getBoundingClientRect()
        const scale = Math.max(r.width / v.videoWidth, r.height / v.videoHeight)
        const sw = r.width / scale
        const sx = (v.videoWidth - sw) / 2
        const sy = (v.videoHeight - r.height / scale) / 2 + (Math.max(0, -r.top)) / scale
        const sh = 90 / scale
        ctx.drawImage(v, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
        let sum = 0
        for (let i = 0; i < data.length; i += 4) {
          sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
        }
        const lum = sum / (data.length / 4) / 255
        const next = current === 'white' ? (lum > 0.62 ? 'black' : 'white') : (lum < 0.5 ? 'white' : 'black')
        if (next !== current) { current = next; setInk(next) }
      } catch {
        // Tainted or not ready — keep the current ink.
      }
    }
    const id = setInterval(tick, 120)
    tick()
    return () => clearInterval(id)
  }, [enabled])
  return enabled ? ink : 'white'
}

/**
 * True once the window or any scrolling element on the page is scrolled
 * away from its top. Listens in the capture phase so it hears scrolls
 * inside panels (Misc's two galleries) as well as the window, and keeps
 * each scroller's offset so one panel at the top doesn't cancel another
 * that isn't. Resets on navigation.
 */
function usePageScrolled(pathname: string): { any: boolean; win: boolean } {
  const [state, setState] = useState({ any: false, win: false })
  useEffect(() => {
    const offsets = new Map<EventTarget, number>()
    const update = () => {
      let any = false
      offsets.forEach(v => { if (v > 4) any = true })
      const win = (offsets.get(document) ?? 0) > 4
      setState(prev => (prev.any === any && prev.win === win ? prev : { any, win }))
    }
    const onScroll = (e: Event) => {
      const t = e.target
      if (t === document || t === window) offsets.set(document, window.scrollY)
      else offsets.set(t as EventTarget, (t as Element).scrollTop ?? 0)
      update()
    }
    offsets.set(document, window.scrollY)
    update()
    document.addEventListener('scroll', onScroll, { capture: true, passive: true })
    return () => document.removeEventListener('scroll', onScroll, { capture: true } as EventListenerOptions)
  }, [pathname])
  return state
}
