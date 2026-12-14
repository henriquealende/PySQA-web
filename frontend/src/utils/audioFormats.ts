/** Audio formats the server reads (utils/audio_io.py): WAV and the lossless FLAC and AIFF. MP3 and Ogg are lossy and refused. */
export const AUDIO_EXTENSIONS = ['.wav', '.flac', '.aif', '.aiff', '.aifc'] as const

/** The `accept` attribute of a file input. */
export const AUDIO_ACCEPT = AUDIO_EXTENSIONS.join(',')

/** The extension of an audio file name, to take it off the name shown in the lists. */
export const AUDIO_EXT_RE = /\.(wav|flac|aiff?|aifc)$/i

export const isAudioName = (name: string): boolean => AUDIO_EXT_RE.test(name)

/** The name without its audio extension. */
export const stripAudioExt = (name: string): string => name.replace(AUDIO_EXT_RE, '')

/** The files whose name ends with one of `exts` and the others (#117: the others are reported, never dropped silently). */
export function partitionByExtension<T extends { name: string }>(files: T[], exts: readonly string[]): { ok: T[]; rejected: T[] } {
  const ok: T[] = [], rejected: T[] = []
  for (const f of files) (exts.some((x) => f.name.toLowerCase().endsWith(x)) ? ok : rejected).push(f)
  return { ok, rejected }
}

/** "WAV, FLAC, AIFF" from a list of extensions (the AIFF variants once). */
export function formatsLabel(exts: readonly string[]): string {
  const names = exts.map((x) => x.replace(/^\./, '').toUpperCase()).map((x) => (x === 'AIF' || x === 'AIFC' ? 'AIFF' : x === 'UNV' ? 'UFF' : x === 'TXT' ? 'CSV' : x))
  return [...new Set(names)].join(', ')
}
