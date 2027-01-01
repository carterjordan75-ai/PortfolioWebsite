'use client'

import FooterBlurb from './FooterBlurb'

const MONO = "ui-monospace, 'SF Mono', 'JetBrains Mono', Menlo, monospace"

/**
 * One slim footer for Index, Misc, project pages and Play, in the header's
 * language: mono 11px uppercase text links, no circles, no glass tile.
 * Email · Instagram on the left, the blurb small and faint in the middle,
 * Top · © (which opens the admin portal) on the right.
 */
export default function SiteFooter({
  pageId,
  dark,
  onEmail,
  onAdmin,
  blurb = true,
  style,
}: {
  pageId?: string
  dark: boolean
  onEmail: () => void
  onAdmin: () => void
  /** Play has no blurb. */
  blurb?: boolean
  style?: React.CSSProperties
}) {
  const link = 'opacity-60 hover:opacity-100 transition-opacity'
  return (
    <footer
      className="px-5 md:px-8 py-4 grid grid-cols-[1fr_auto] md:grid-cols-[1fr_auto_1fr] items-baseline gap-6 text-[11px] uppercase tracking-[0.06em]"
      style={{
        fontFamily: MONO,
        borderTop: `1px solid ${dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)'}`,
        ...style,
      }}
    >
      <div className="flex gap-6">
        <button onClick={onEmail} className={`uppercase ${link}`}>Email</button>
        <a href="https://instagram.com/jordanscarter" target="_blank" rel="noopener noreferrer" className={link}>Instagram</a>
      </div>
      {blurb ? (
        <FooterBlurb
          pageId={pageId}
          className="hidden md:block text-[10px] tracking-[0.04em] max-w-3xl text-center truncate"
          style={{ opacity: 0.4 }}
        />
      ) : <span className="hidden md:block" />}
      <div className="flex gap-6 justify-self-end">
        <button onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className={`uppercase ${link}`} aria-label="Back to top">Top ↑</button>
        <button onClick={onAdmin} className={`uppercase ${link}`} aria-label="© 2026">© 2026</button>
      </div>
    </footer>
  )
}
