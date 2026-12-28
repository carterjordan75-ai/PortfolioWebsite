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

      {/* Upper part: the mark and a short bio, centred in the space
          above the passcode. Same words as the info popup (admin → info),
          read on the server so the gate needs no login to show them. */}
      <div className="relative flex-1 w-full flex flex-col items-center justify-center text-center min-h-0">
        <div
          className="block mb-7"
          style={{ width: 'clamp(10rem, 24vw, 17rem)' }}
          draggable={false}
          onDragStart={(e) => e.preventDefault()}
        >
          {/* XOXO wordmark, animated once then held. White ink: the
              backdrop is always the dark video. */}
          <XoxoBrandLoader ink="#ffffff" />
        </div>

        <p
          className="text-[9px] md:text-[10px] tracking-[0.2em] uppercase font-bold mb-4"
          style={{ color: 'rgba(255,255,255,0.6)', textShadow: '0 1px 6px rgba(0,0,0,0.5)' }}
        >
          {bio.subtitle}
        </p>
        <p
          className="text-[10px] md:text-[11px] leading-[1.7] tracking-[0.06em] uppercase font-bold max-w-[440px]"
          style={{ color: 'rgba(255,255,255,0.85)', textShadow: '0 1px 8px rgba(0,0,0,0.55)' }}
        >
          {bio.blurb}
        </p>
        <p
          className="mt-5 text-[9px] tracking-[0.14em] uppercase flex items-center gap-2"
          style={{ color: 'rgba(255,255,255,0.55)', textShadow: '0 1px 6px rgba(0,0,0,0.5)' }}
        >
          <span>{bio.location}</span>
          <span style={{ color: 'rgba(255,255,255,0.25)' }}>|</span>
          <span>Currently at <span className="font-black" style={{ color: '#fff' }}>{bio.currentlyAt}</span></span>
        </p>
      </div>

      {/* Bottom: the passcode, one row. */}
      <form
        onSubmit={handleSubmit}
        className="relative w-full max-w-sm flex flex-col items-center text-center pb-10 md:pb-12"
      >
        <p
          className="text-[9px] uppercase tracking-[0.22em] font-bold mb-3"
          style={{ opacity: 0.55, color: '#fff', textShadow: '0 1px 6px rgba(0,0,0,0.5)' }}
        >
          Currently under construction
        </p>
        <div className="w-full flex items-center gap-2">
        <input
          type="password"
          value={passcode}
          onChange={(e) => { setPasscode(e.target.value); setError('') }}
          placeholder="Enter passcode"
          autoFocus
          className="flex-1 min-w-0 text-center text-[12px] uppercase tracking-[0.18em] font-bold py-3 px-4 rounded-full outline-none"
          style={{
            background: 'rgba(255,255,255,0.08)',
            border: `1px solid ${error ? '#ff6666' : 'rgba(255,255,255,0.22)'}`,
            color: '#fff',
            backdropFilter: 'blur(10px)',
            WebkitBackdropFilter: 'blur(10px)',
            transition: 'border-color 0.18s ease-out, background 0.18s ease-out',
          }}
        />


        <button
          type="submit"
          disabled={submitting || !passcode}
          className="shrink-0 py-3 px-6 rounded-full text-[10px] uppercase tracking-[0.18em] font-bold transition-all hover:scale-105 disabled:opacity-30 disabled:cursor-not-allowed"
          style={{
            background: 'rgba(255,255,255,0.92)',
            color: '#0a0a0a',
            border: 'none',
          }}
        >
          {submitting ? 'Checking…' : 'Enter'}
        </button>
        </div>
        {error && (
          <p className="text-[10px] uppercase tracking-[0.15em] font-bold mt-3" style={{ color: '#ff8080', textShadow: '0 1px 4px rgba(0,0,0,0.5)' }}>
            {error}
          </p>
        )}
      </form>
    </main>
  )
}
