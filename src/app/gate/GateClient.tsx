'use client'

import { useState, FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import XoxoBrandLoader from '@/components/XoxoBrandLoader'

export type GateBio = { subtitle: string; blurb: string; location: string; currentlyAt: string }

export default function GateClient({ bio }: { bio: GateBio }) {
  const [passcode, setPasscode] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const router = useRouter()

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      const res = await fetch('/api/gate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      })
      if (res.ok) {
        router.push('/')
        router.refresh()
      } else {
        setError('Incorrect passcode')
        setSubmitting(false)
      }
    } catch {
      setError('Something went wrong')
      setSubmitting(false)
    }
  }

  return (
    <main
      className="fixed inset-0 flex flex-col items-center px-6 overflow-hidden"
      style={{ background: '#000', color: '#fff' }}
    >
      {/* Blurred home video backdrop. Path is the bonfire home-video that's
          already shipped in /public/assets/home-videos and served by the
          /assets/* static route (which middleware lets through unauthed, so
          this works on the gate page before login). The blur + slight scale
          gives a soft, painterly backdrop without crisp edges. */}
      <video
        autoPlay
        muted
        loop
        playsInline
        src="/assets/home-videos/jordan-carter-home-videos-bonfire01webm-bonfire01-mozqomuj.webm"
        className="absolute inset-0 w-full h-full object-cover"
        style={{
          filter: 'blur(48px) saturate(1.4) brightness(0.55)',
          transform: 'scale(1.15)',
          willChange: 'transform, filter',
        }}
      />
      {/* Soft dark overlay — adds extra contrast for white text without
          crushing the warm orange of the fire underneath. */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{ background: 'radial-gradient(circle at center, rgba(0,0,0,0.15) 0%, rgba(0,0,0,0.55) 100%)' }}
      />

      {/* Top: name, set like the info popup, with the XOXO mark under it. */}
      <header className="relative w-full flex flex-col items-center text-center pt-14 md:pt-16">
        <h1 className="leading-[1] whitespace-nowrap" style={{ textShadow: '0 2px 14px rgba(0,0,0,0.45)' }}>
          <span className="font-light text-[clamp(1.6rem,5vw,3.4rem)] tracking-[-0.01em]">(</span>
          <span className="font-black text-[clamp(1.8rem,5.6vw,3.8rem)] tracking-[-0.02em] uppercase">Jordan</span>
          <span className="font-extralight text-[clamp(1.1rem,3.2vw,2.2rem)] tracking-[0.1em] uppercase" style={{ color: 'rgba(255,255,255,0.6)' }}>&apos;</span>
          <span className="font-black text-[clamp(1.8rem,5.6vw,3.8rem)] tracking-[-0.02em] uppercase">Carter</span>
          <span className="font-light text-[clamp(1.6rem,5vw,3.4rem)] tracking-[-0.01em]">)</span>
        </h1>
        <div
          className="block mt-4"
          style={{ width: 'clamp(7rem, 13vw, 10rem)' }}
          draggable={false}
          onDragStart={(e) => e.preventDefault()}
        >
          {/* Animated once, then held. White ink over the dark video. */}
          <XoxoBrandLoader ink="#ffffff" />
        </div>
      </header>

      {/* Middle: the bio, same words as the info popup (admin → info). */}
      <section className="relative flex-1 w-full flex flex-col items-center justify-center text-center min-h-0 py-6">
        <p className="text-[10px] tracking-[0.15em] uppercase mb-4" style={{ color: 'rgba(255,255,255,0.6)' }}>
          [{bio.subtitle}]
        </p>
        <p
          className="text-[11px] md:text-[12px] leading-[1.65] tracking-[0.04em] uppercase font-black max-w-[460px]"
          style={{ color: 'rgba(255,255,255,0.9)', textShadow: '0 1px 8px rgba(0,0,0,0.55)' }}
        >
          {bio.blurb}
        </p>
        <p className="mt-5 text-[10px] tracking-[0.15em] uppercase flex flex-wrap justify-center gap-x-4 gap-y-1" style={{ color: 'rgba(255,255,255,0.6)' }}>
          <span>[{bio.location}]</span>
          <span>[currently at <span className="font-black" style={{ color: '#fff' }}>{bio.currentlyAt}</span>]</span>
        </p>
      </section>

      {/* Bottom: the passcode — outline field and a round outline Enter,
          the same shapes as the footer buttons across the site. */}
      <form
        onSubmit={handleSubmit}
        className="relative w-full max-w-sm flex flex-col items-center text-center pb-10 md:pb-12"
      >
        <p className="text-[10px] tracking-[0.15em] uppercase mb-3" style={{ color: 'rgba(255,255,255,0.55)' }}>
          [currently under construction]
        </p>
        <div className="w-full flex items-center gap-3">
          <input
            type="password"
            value={passcode}
            onChange={(e) => { setPasscode(e.target.value); setError('') }}
            placeholder="Passcode"
            aria-label="Passcode"
            autoFocus
            className="flex-1 min-w-0 h-14 text-center text-[13px] uppercase tracking-[0.2em] font-black px-5 rounded-full outline-none placeholder:text-white/40 focus:bg-white/10"
            style={{
              background: 'transparent',
              border: `1.5px solid ${error ? '#ff6666' : 'rgba(255,255,255,0.7)'}`,
              color: '#fff',
              transition: 'border-color 0.18s ease-out, background 0.18s ease-out',
            }}
          />
          <button
            type="submit"
            disabled={submitting || !passcode}
            aria-label="Enter"
            title="Enter"
            className="shrink-0 w-14 h-14 rounded-full flex items-center justify-center transition-all hover:scale-105 disabled:opacity-35 disabled:hover:scale-100 disabled:cursor-not-allowed"
            style={{ border: '1.5px solid rgba(255,255,255,0.7)', color: '#fff', background: passcode ? 'rgba(255,255,255,0.12)' : 'transparent' }}
          >
            {submitting ? '…' : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M4 12h15M13 6l6 6-6 6" />
              </svg>
            )}
          </button>
        </div>
        <p className="h-4 mt-3 text-[10px] uppercase tracking-[0.15em] font-black" style={{ color: '#ff8080' }} aria-live="polite">
          {error ? `[${error}]` : ''}
        </p>
      </form>
    </main>
  )
}
