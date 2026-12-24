import { useEffect } from 'react'
import { Play, Pause, Square, Volume2, VolumeX } from 'lucide-react'
import { useAudioPlayer } from '../hooks/useAudioPlayer'
import { useStore } from '../store/useStore'
import { useT } from '../i18n'
import { listenIndexForKey } from '../utils/compare'

/** A file that can be heard: the selected file (A) first, then the files compared with it. */
export interface Listenable { src: string; name: string; letter: string; color: string }

interface Props {
  src: string | null
  fileName?: string
  alts?: Listenable[]      // the files compared with the selected one (B, C ...): with them the player switches between the files, at the same point, without stopping
  refColor?: string        // A's colour in the charts
  onError?: () => void     // the stream could not be loaded (for example the server forgot the file)
}

function fmtTime(s: number) {
  if (!isFinite(s)) return '0:00'
  const m = Math.floor(s / 60)
  const sec = String(Math.floor(s % 60)).padStart(2, '0')
  return `${m}:${sec}`
}

const typing = (el: EventTarget | null) => {
  const e = el as HTMLElement | null
  return !!e && (e.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.tagName))
}

export default function AudioPlayer({ src, fileName, alts = [], refColor, onError }: Props) {
  const t = useT()
  const { state, play, pause, stop, seek, setVolume, toggleMute, side, switchTo } = useAudioPlayer(src, onError, alts.map(a => a.src))
  const { isPlaying, currentTime, duration, volume, isMuted } = state
  const progress = duration > 0 ? (currentTime / duration) * 100 : 0
  const setAudioPlayback = useStore((s) => s.setAudioPlayback)
  const hasAb = !!src && alts.length > 0
  const heardList: Listenable[] = [{ src: src ?? '', name: fileName ?? '', letter: 'A', color: refColor ?? '' }, ...alts]

  // Sync play/pause/duration to store (NormalView reads these for cursor)
  useEffect(() => {
    setAudioPlayback(isPlaying, duration)
  }, [isPlaying, duration, setAudioPlayback])

  // Keys A and B, and 1-8 (1 is A, 2 is B ...), choose the file to hear, as long as the cursor is not in a text box
  useEffect(() => {
    if (!hasAb) return
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return
      const i = listenIndexForKey(e.key, 1 + alts.length)
      if (i !== null) { e.preventDefault(); switchTo(i) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [hasAb, switchTo, alts.length])

  const heard = hasAb ? heardList[side]?.name : fileName

  return (
    // On a phone all share one row; with files to switch between, the seek bar takes its own row on top. The volume slider is left
    // out there (iOS ignores the page's volume: the phone's buttons set it), only mute stays.
    <div className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1.5 px-3 sm:px-4 py-2 land:py-1 bg-panel border-t border-border rounded-b-lg" data-testid="audio-player">
      {/* Controls */}
      <div className="flex items-center gap-1 shrink-0">
        <button title={t(isPlaying ? 'aur.ab.pause' : 'aur.ab.play')}
          onClick={isPlaying ? pause : play}
          disabled={!src}
          aria-label={t(isPlaying ? 'aur.ab.pause' : 'aur.ab.play')}
          className="icon-btn icon-btn-primary"
        >
          {isPlaying ? <Pause size={16} /> : <Play size={16} className="ml-0.5" />}
        </button>
        <button title={t('pp.proc.live.stop')}
          onClick={stop}
          disabled={!src}
          aria-label={t('pp.proc.live.stop')}
          className="icon-btn icon-btn-ghost"
        >
          <Square size={14} />
        </button>
      </div>

      {/* Seek bar */}
      <div className={`flex items-center gap-2 flex-1 min-w-0 ${hasAb ? 'basis-full order-first sm:order-none sm:basis-auto land:order-none land:basis-0' : ''}`}>
        <span className="text-[11px] text-muted w-8 text-right shrink-0 tabular-nums">{fmtTime(currentTime)}</span>
        <input
          type="range"
          min={0}
          max={duration || 1}
          step={0.01}
          value={currentTime}
          disabled={!src}
          onChange={(e) => seek(Number(e.target.value))}
          aria-label={t('aur.ab.seek')}
          className="flex-1 min-w-0 mx-1.5"
        />
        <span className="text-[11px] text-muted w-8 shrink-0 tabular-nums">{fmtTime(duration)}</span>
      </div>

      {/* A/B/C...: the selected file against the ones it is compared with (keys A, B and 1-8) */}
      {hasAb && (
        <div className="seg" role="group" aria-label={t('pp.player.ab')} data-testid="listen-switch">
          {heardList.map((f, i) => (
            <button
              key={f.letter}
              onClick={() => switchTo(i)}
              aria-pressed={side === i}
              title={t('pp.player.hear', { name: f.name, key: i === 0 ? 'A / 1' : i === 1 ? 'B / 2' : String(i + 1) })}
              style={side === i && f.color ? { background: f.color, color: 'rgb(var(--c-dark))' } : undefined}
            >
              {f.letter}
            </button>
          ))}
        </div>
      )}

      {/* Volume */}
      <div className="flex items-center gap-1.5 shrink-0 ml-auto sm:ml-0">
        <button onClick={toggleMute} title={t('aur.ab.mute')} aria-label={t('aur.ab.mute')} className="icon-btn icon-btn-ghost !w-8 !h-8">
          {isMuted || volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </button>
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={isMuted ? 0 : volume}
          onChange={(e) => setVolume(Number(e.target.value))}
          aria-label={t('aur.ab.volume')}
          className="w-16 mr-1 hidden sm:block"
        />
      </div>

      {/* File name */}
      {heard && (
        <span className="text-[11px] text-muted truncate max-w-[120px] hidden lg:block" title={heard}>
          {heard}
        </span>
      )}
    </div>
  )
}
