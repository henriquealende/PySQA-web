#!/usr/bin/env bash
# Runs every backend check of dev-tests (no-server first, then the ones that start their own server) from backend/.
# Every script exits non-zero when it has a FAIL. Usage: bash dev-tests/run_all.sh [python]
PY="${1:-python}"
cd "$(dirname "$0")/../backend" || exit 2
NOSERVER="test_static_paths test_channels test_extra_metrics test_frf test_filter_sos test_process_preview test_series_stats test_weighting_metrics test_views test_batch_limits
test_formats test_multichannel test_octave_iec test_spectrum_welch test_spectrogram_cal test_loudness_n5 test_t_labels test_fluctuation_ecma test_provenance test_wave_stats test_ipm test_calibrator test_removed_metric test_field_type_metrics test_levels_modulation test_example_sounds test_tonality_aures test_tonal_audibility test_binaural test_roughness_lean test_security test_float32_storage test_orders test_vold_kalman test_modal test_example_frf test_uff_files test_view_slot test_flow test_flow_truth test_modal_truth test_postprocessing_truth test_aural_truth test_accounts_db test_accounts_api test_accounts_items test_accounts_gating test_google_signin test_level_independent changelog_section validation"
SERVER="test_section test_ids test_export test_fidelity test_limits test_limits_estimate test_jobs test_lang test_aural"
failed=""
for t in $NOSERVER $SERVER; do
  f="../dev-tests/$t.py"
  echo "::group::$t"
  if "$PY" "$f"; then echo "OK   $t"; else echo "FAIL $t"; failed="$failed $t"; fi
  echo "::endgroup::"
done
if [ -n "$failed" ]; then echo "FAILED:$failed"; exit 1; fi
echo "ALL BACKEND CHECKS PASSED"
