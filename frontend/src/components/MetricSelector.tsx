import clsx from 'clsx'
import { MetricKey } from '../types'
import { t, useT } from '../i18n'
import { FIELD_TYPE_METRICS } from '../utils/fieldType'

interface Group {
  label: string
  labelKey?: string
  items: { key: MetricKey; label: string; fullLabel: string }[]
}

const GROUPS: Group[] = [
  {
    label: 'Visualisation', labelKey: 'pp.metric.visualisation',
    items: [{ key: 'none', label: 'Time — Frequency', fullLabel: 'Time — Frequency' }],
  },
  {
    label: 'Loudness',
    items: [
      { key: 'loudness_zwk',  label: 'ISO 532-1 (Zwicker)', fullLabel: 'Loudness ISO 532-1 (Zwicker)' },
      { key: 'loudness_ecma', label: 'ECMA-418-2',           fullLabel: 'Loudness ECMA-418-2' },
    ],
  },
  {
    label: 'Roughness',
    items: [
      { key: 'roughness_dw',   label: 'Daniel & Weber', fullLabel: 'Roughness D&W' },
      { key: 'roughness_ecma', label: 'ECMA-418-2',     fullLabel: 'Roughness ECMA-418-2' },
    ],
  },
  {
    label: 'Sharpness',
    items: [
      { key: 'sharpness_din',      label: 'DIN 45692',        fullLabel: 'Sharpness DIN 45692' },
      { key: 'sharpness_aures',    label: 'Aures',            fullLabel: 'Sharpness Aures' },
      { key: 'sharpness_bismarck', label: 'von Bismarck',     fullLabel: 'Sharpness von Bismarck' },
      { key: 'sharpness_fastl',    label: 'Fastl',            fullLabel: 'Sharpness Fastl' },
    ],
  },
  {
    label: 'Other metrics', labelKey: 'pp.metric.otherMetrics',
    items: [
      { key: 'fluctuation_ecma',     label: 'Fluct. Strength ECMA-418-2', fullLabel: 'Fluctuation Strength ECMA-418-2' },
      { key: 'tonality_ecma',        label: 'Tonality ECMA-418-2',     fullLabel: 'Tonality ECMA-418-2' },
      { key: 'tonality_aures',       label: 'Tonality Aures',          fullLabel: 'Tonality Aures (1985)' },
      { key: 'tonal_audibility',     label: 'Tonal audibility ISO/TS 20065', fullLabel: 'Tonal audibility ISO/TS 20065' },
      { key: 'tnr_ecma',             label: 'TNR ECMA-74',             fullLabel: 'Tone-to-noise ratio ECMA-74' },
      { key: 'pr_ecma',              label: 'PR ECMA-74',              fullLabel: 'Prominence ratio ECMA-74' },
      { key: 'sii_ansi',             label: 'SII ANSI S3.5',           fullLabel: 'Speech Intelligibility Index ANSI S3.5' },
      { key: 'ipm',                  label: 'IPM',                     fullLabel: 'IPM' },
    ],
  },
  {
    label: 'Levels and modulation', labelKey: 'pp.metric.levelsGroup',
    items: [
      { key: 'level_laf',            label: 'LAF IEC 61672-1',         fullLabel: 'Sound level LAF IEC 61672-1' },
      { key: 'level_las',            label: 'LAS IEC 61672-1',         fullLabel: 'Sound level LAS IEC 61672-1' },
      { key: 'modulation_spectrum',  label: 'Modulation spectrum',     fullLabel: 'Modulation spectrum (critical bands)' },
    ],
  },
]

/** The metrics that use the field type, grouped as in the selector: "Loudness: ISO 532-1 (Zwicker), ECMA-418-2 · Sharpness: DIN 45692, Aures, ..." */
export function fieldTypeMetricList(): string {
  return GROUPS
    .map((g) => ({ g, items: g.items.filter((i) => (FIELD_TYPE_METRICS as string[]).includes(i.key)) }))
    .filter((x) => x.items.length)
    .map(({ g, items }) => `${g.labelKey ? t(g.labelKey) : g.label}: ${items.map((i) => i.label).join(', ')}`)
    .join(' · ')
}

export function metricLabel(key: MetricKey): string {
  if (key === 'none') return t('pp.metric.timeFreq')
  for (const g of GROUPS) {
    const item = g.items.find((i) => i.key === key)
    if (item) return item.fullLabel
  }
  return key
}

interface Props {
  value: MetricKey
  onChange: (k: MetricKey) => void
  disabled?: boolean
  shortcut?: boolean      // the sidebar selector, which the M key focuses; false for a second selector (Orders > Metric x RPM)
  testId?: string
}

export default function MetricSelector({ value, onChange, disabled, shortcut = true, testId }: Props) {
  const t = useT()
  return (
    <select
      value={value}
      disabled={disabled}
      data-shortcut={shortcut ? 'metric' : undefined}
      data-testid={testId}
      onChange={(e) => onChange(e.target.value as MetricKey)}
      className={clsx(
        'bg-panel border border-field text-xs text-white rounded px-2 py-1.5',
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal focus:border-teal disabled:opacity-40 cursor-pointer',
        'w-full'
      )}
    >
      {GROUPS.map((g) => (
        <optgroup key={g.label} label={g.labelKey ? t(g.labelKey) : g.label}>
          {g.items.map((item) => (
            <option key={item.key} value={item.key}>
              {item.key === 'none' ? t('pp.metric.timeFreq') : item.fullLabel}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  )
}
