import { useRef, useState, useCallback, useEffect } from 'react'

export interface PlayerState {
  isPlaying: boolean
  currentTime: number
  duration: number
  volume: number
  isMuted: boolean
}

/** Which file is heard: 0 is A (the selected file), 1 is B, the first file compared with it, 2 is C ... */
export type ListenIndex = number

/**
 * Module-level ref updated on every timeupdate — lets NormalView read
 * currentTime in a RAF loop without causing store re-renders at 4 Hz.
 */
export const audioCurrentTimeRef = { current: 0 }

/** The <audio> element being heard, and callbacks run whenever its time changes (playing, seeking, ending). */
export const audioElementRef: { current: HTMLAudioElement | null } = { current: null }
export const audioTimeListeners = new Set<() => void>()
/** Play / pause of the player on screen, for the keyboard shortcut (the player registers it while it is mounted). */
export const audioControls: { current: { toggle: () => void } | null } = { current: null }
const notifyTime = () => audioTimeListeners.forEach((f) => f())

/**
 * The player of the selected file. With `altSrcs` (the files compared with it: B, C ...) one more element per file is kept ready, and
 * `switchTo(i)` changes between them at the same instant, keeping the time and the play state: an A/B (or A/B/C...) listening test.
 */
export function useAudioPlayer(src: string | null, onError?: () => void, altSrcs: string[] = []) {
  const audioRef = useRef<HTMLAudioElement | null>(null)   // A
  const altRefs = useRef<(HTMLAudioElement | null)[]>([])  // B, C ...
  const sideRef = useRef<ListenIndex>(0)
  const [side, setSide] = useState<ListenIndex>(0)
  const onErrorRef = useRef(onError)
  onErrorRef.current = onError
  const [state, setState] = useState<PlayerState>({
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    volume: 1,
    isMuted: false,
  })
  const stateRef = useRef(state)
  stateRef.current = state

  // The element being heard
  const current = () => (sideRef.current > 0 ? (altRefs.current[sideRef.current - 1] ?? audioRef.current) : audioRef.current)

  // The same wiring for both elements; only the one being heard drives the time, the progress and the end
  const wire = useCallback((audio: HTMLAudioElement) => {
    const heard = () => audio === current()
    const sync = () => {
      if (!heard()) return
      audioCurrentTimeRef.current = audio.currentTime
      setState((s) => ({ ...s, currentTime: audio.currentTime, duration: audio.duration || 0 }))
      notifyTime()
    }
    const onEnded = () => {
      if (!heard()) return
      audioCurrentTimeRef.current = 0
      setState((s) => ({ ...s, isPlaying: false, currentTime: 0 }))
      notifyTime()
    }
    const onLoaded = () => { if (heard()) setState((s) => ({ ...s, duration: audio.duration || 0 })) }
    const onFail = () => { if (heard()) onErrorRef.current?.() }
    audio.volume = stateRef.current.volume
    audio.muted = stateRef.current.isMuted
    audio.addEventListener('timeupdate', sync)
    audio.addEventListener('ended', onEnded)
    audio.addEventListener('loadedmetadata', onLoaded)
    audio.addEventListener('error', onFail)
    return () => {
      audio.pause()
      audio.removeEventListener('timeupdate', sync)
      audio.removeEventListener('ended', onEnded)
      audio.removeEventListener('loadedmetadata', onLoaded)
      audio.removeEventListener('error', onFail)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Re-create the main element when the file changes (and go back to A)
  useEffect(() => {
    const audio = new Audio()
    audioRef.current = audio
    altRefs.current.forEach(a => a?.pause())         // a new file: the compared ones stop too
    sideRef.current = 0
    setSide(0)
    audioElementRef.current = audio
    const unwire = wire(audio)
    if (src) audio.src = src
    return () => {
      unwire()
      audioCurrentTimeRef.current = 0
      if (audioElementRef.current === audio) audioElementRef.current = null
      notifyTime()
    }
  }, [src, wire])

  // The elements of the compared files, ready (preloaded) so that switching is immediate
  const altKey = altSrcs.join('\n')
  useEffect(() => {
    if (!altSrcs.length) { altRefs.current = []; return }
    const audios = altSrcs.map((u) => { const a = new Audio(); a.preload = 'auto'; a.src = u; return a })
    altRefs.current = audios
    const unwires = audios.map((a) => wire(a))
    return () => {
      const heard = sideRef.current > 0 ? audios[sideRef.current - 1] : null
      unwires.forEach((u) => u())
      if (altRefs.current === audios) altRefs.current = []
      if (heard) {           // the compared file went away while it was being heard: back to A, from the same point
        sideRef.current = 0
        setSide(0)
        const a = audioRef.current
        if (a) { a.currentTime = heard.currentTime; audioElementRef.current = a }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [altKey, wire])

  const play = useCallback(() => {
    const a = current()
    if (a?.error) a.load()          // the stream failed earlier (for example the server was asleep): try again
    a?.play()?.catch(() => setState((s) => ({ ...s, isPlaying: false })))
    setState((s) => ({ ...s, isPlaying: true }))
  }, [])

  const pause = useCallback(() => {
    current()?.pause()
    setState((s) => ({ ...s, isPlaying: false }))
  }, [])

  const stop = useCallback(() => {
    const a = current()
    if (!a) return
    a.pause()
    a.currentTime = 0
    setState((s) => ({ ...s, isPlaying: false, currentTime: 0 }))
  }, [])

  const seek = useCallback((t: number) => {
    const a = current()
    if (a) a.currentTime = t
    setState((s) => ({ ...s, currentTime: t }))
  }, [])

  const setVolume = useCallback((v: number) => {
    if (audioRef.current) audioRef.current.volume = v
    altRefs.current.forEach(a => { if (a) a.volume = v })
    setState((s) => ({ ...s, volume: v, isMuted: v === 0 }))
  }, [])

  const toggleMute = useCallback(() => {
    const a = current()
    if (!a) return
    const next = !a.muted
    if (audioRef.current) audioRef.current.muted = next
    altRefs.current.forEach(a => { if (a) a.muted = next })
    setState((s) => ({ ...s, isMuted: next }))
  }, [])

  useEffect(() => {
    audioControls.current = { toggle: () => { if (stateRef.current.isPlaying) pause(); else play() } }
    return () => { audioControls.current = null }
  }, [play, pause])

  /** Hears the other file from the same point, still playing if it was playing. */
  const switchTo = useCallback((target: ListenIndex) => {
    const from = current()
    const to = target > 0 ? altRefs.current[target - 1] : audioRef.current
    if (!from || !to || from === to) return
    const wasPlaying = !from.paused
    to.currentTime = Math.min(from.currentTime, Number.isFinite(to.duration) && to.duration > 0 ? to.duration : from.currentTime)
    sideRef.current = target
    audioElementRef.current = to
    if (wasPlaying) void to.play().catch(() => setState((s) => ({ ...s, isPlaying: false })))
    from.pause()
    setSide(target)
    audioCurrentTimeRef.current = to.currentTime
    setState((s) => ({ ...s, currentTime: to.currentTime, duration: to.duration || 0 }))
    notifyTime()
  }, [])

  return { state, play, pause, stop, seek, setVolume, toggleMute, side, switchTo }
}
