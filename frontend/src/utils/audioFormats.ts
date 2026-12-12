/** Audio formats the server reads (utils/audio_io.py): WAV and the lossless FLAC and AIFF. MP3 and Ogg are lossy and refused. */
export const AUDIO_EXTENSIONS = ['.wav', '.flac', '.aif', '.aiff', '.aifc'] as const

/** The `accept` attribute of a file input. */
export const AUDIO_ACCEPT = AUDIO_EXTENSIONS.join(',')

/** The extension of an audio file name, to take it off the name shown in the lists. */
export const AUDIO_EXT_RE = /\.(wav|flac|aiff?|aifc)$/i

export const isAudioName = (name: string): boolean => AUDIO_EXT_RE.test(name)

/** The name without its audio extension. */
export const stripAudioExt = (name: string): string => name.replace(AUDIO_EXT_RE, '')
