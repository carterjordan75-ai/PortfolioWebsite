import { readVersionedJson } from '@/lib/blobStore'
import seedPages from '../../../data/pages.json'
import GateClient, { type GateBio } from './GateClient'

// Read fresh on every visit so edits to the bio in the admin show here
// straight away, like they do in the info popup.
export const dynamic = 'force-dynamic'

const DEFAULTS: GateBio = {
  subtitle: 'Generative & 3D Motion',
  blurb: 'A multidisciplinary creative working at the intersection of technology and craft. Building visual systems that feel alive, intentional, and unmistakably human.',
  location: 'Melbourne, Aus',
  currentlyAt: 'META',
}

/**
 * The gate is the one page anyone can see, so it is given only the four
 * public bio fields from the info popup — never the rest of the pages
 * document, and never the email address.
 */
async function readBio(): Promise<GateBio> {
  try {
    const pages = await readVersionedJson<Record<string, Record<string, unknown>>>(
      'state/pages.json',
      seedPages as Record<string, Record<string, unknown>>,
    )
    const d = pages['info-popup'] || {}
    const pick = (k: keyof GateBio) =>
      typeof d[k] === 'string' && (d[k] as string).trim() ? (d[k] as string) : DEFAULTS[k]
    return { subtitle: pick('subtitle'), blurb: pick('blurb'), location: pick('location'), currentlyAt: pick('currentlyAt') }
  } catch {
    return DEFAULTS
  }
}

export default async function GatePage() {
  return <GateClient bio={await readBio()} />
}
