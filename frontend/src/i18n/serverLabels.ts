/** Axis and threshold names that the server sends with a metric result (always in English), mapped to dictionary keys. */
const KEYS: Record<string, string> = {
  'Specific Loudness (sone/Bark)': 'srv.specificLoudness',
  'Specific Loudness ECMA (sone/Bark HMS)': 'srv.specificLoudnessEcma',
  'Specific Sharpness (acum/Bark)': 'srv.specificSharpness',
  'Specific Roughness (asper/Bark)': 'srv.specificRoughness',
  'Specific Roughness ECMA (asper/Bark HMS)': 'srv.specificRoughnessEcma',
  'Specific Fluctuation Strength (vacil/Bark)': 'srv.specificFluctuation',
  'Specific Tonality ECMA (tu/Bark)': 'srv.specificTonality',
  'Impulsive Threshold (5 dB)': 'srv.impulsiveThreshold',
  'Loudness N(t)': 'srv.tLoudness',
  'Sharpness S(t)': 'srv.tSharpness',
  'Roughness R(t)': 'srv.tRoughness',
  'Fluctuation strength F(t)': 'srv.tFluctuation',
  'Tonality T(t)': 'srv.tTonality',
  'Tonality K(t)': 'srv.tTonalityK',
  'Tonal audibility ΔL(t)': 'srv.tAudibility',
  'Audibility of each tone, decisive spectrum (dB)': 'srv.audibilityTone',
  'Level excess of each component, most tonal frame (dB)': 'srv.auresExcess',
  'IPM(t)': 'srv.tIpm',
  'Sound level LAF(t)': 'srv.tLaf',
  'Sound level LAS(t)': 'srv.tLas',
  'Level exceeded LAF (dB)': 'srv.exceededLaf',
  'Level exceeded LAS (dB)': 'srv.exceededLas',
  'Level exceeded LAF (dBFS)': 'srv.exceededLafFs',
  'Level exceeded LAS (dBFS)': 'srv.exceededLasFs',
  'Percentage of time exceeded (%)': 'srv.percentExceeded',
  'Modulation frequency (Hz)': 'srv.modFrequency',
  'Modulation depth m': 'srv.modDepth',
}

export function serverLabel(label: string | undefined, t: (key: string) => string): string | undefined {
  if (!label) return label
  const key = KEYS[label]
  return key ? t(key) : label
}
