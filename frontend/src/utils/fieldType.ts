import type { MetricKey } from '../types'

/**
 * The metrics that use the field type (free or diffuse): the models that take the sound field as an input. It is the single list the help text of the Metrics tab
 * is built from; dev-tests/test_field_type_metrics.py checks it against what backend `_dispatch_metric` really passes on.
 */
export const FIELD_TYPE_METRICS: Exclude<MetricKey, 'none'>[] = [
  'loudness_zwk', 'loudness_ecma',
  'sharpness_din', 'sharpness_aures', 'sharpness_bismarck', 'sharpness_fastl',
  'roughness_ecma', 'fluctuation_ecma', 'tonality_ecma', 'tonality_aures',
]
