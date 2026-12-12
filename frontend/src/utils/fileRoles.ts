import type { AudioFile } from '../types'

/**
 * What a file in the session is for. A recording of an acoustic calibrator is only there to measure a microphone
 * sensitivity: it is not an analysis file, so it does not appear in the file list, in Batch, in "compare with", in
 * "apply to all files" or in the exports. An existing analysis file chosen as the calibrator keeps its role.
 */
export const isAnalysis = (f: Pick<AudioFile, 'role'>): boolean => f.role !== 'calibrator'
export const analysisFiles = <T extends Pick<AudioFile, 'role'>>(files: T[]): T[] => files.filter(isAnalysis)
export const calibratorFiles = <T extends Pick<AudioFile, 'role'>>(files: T[]): T[] => files.filter((f) => !isAnalysis(f))
