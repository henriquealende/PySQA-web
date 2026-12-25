/**
 * The chain of Audio Preparation in and out of the page (#31): the current chain as a portable object, putting a chain
 * back (a synthetic room is made again on the server) and the copy kept in this browser (localStorage `pysqa.auralChain`),
 * so a reload does not lose the settings. The checks are pure, in `utils/auralChain.ts`.
 */
import { useAuralStore } from '../../store/useAuralStore'
import { chainFile, isDefault, resolveChain, toPortable, type PortableChain } from '../../utils/auralChain'
import { applySyntheticRoom } from './synthRoom'

const KEY = 'pysqa.auralChain'

export function currentChain(): PortableChain {
  const s = useAuralStore.getState()
  return toPortable(
    { hrtf: s.hrtf, env: s.env, noise: s.noise, headphone: s.headphone, level: s.level, synth: s.synth, synthAssetId: s.synthAssetId, synthUsed: s.synthUsed, scene: s.scene },
    s.assets,
  )
}

/** Puts a chain on the page; returns the names of the uploaded files this session does not have. */
export async function applyChain(c: PortableChain, sessionId: string, fs: number, synthName: string): Promise<string[]> {
  const s = useAuralStore.getState()
  const r = resolveChain(c, s.assets)
  s.setHrtf(r.hrtf)
  s.setNoise(r.noise)
  s.setHeadphone(r.headphone)
  s.setLevel(r.level)
  s.setEnv(r.env)
  if (r.synth) {
    s.setSynth(r.synth)
    await applySyntheticRoom(sessionId, fs, synthName, r.synth)
  }
  useAuralStore.getState().setScene(r.scene)
  return r.missing
}

/** The chain kept in this browser, or null. */
export function storedChain(): string | null {
  try { return localStorage.getItem(KEY) } catch { return null }
}

export function storeChain(c: PortableChain) {
  try {
    if (isDefault(c)) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, JSON.stringify(chainFile(c, new Date())))
  } catch { /* not remembered: the page starts from the defaults next time */ }
}
