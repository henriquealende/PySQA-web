// Metrics against RPM (utils/orderMetric.ts, #45 stage 2): a metric's curve over time grouped by the RPM steps of the order analysis.
// Expected values are worked out by hand from the inputs. Run: cd frontend && node ../dev-tests/test_order_metric.js
const { loadTs, check, close, done } = require('./ts_load')
const M = loadTs('utils/orderMetric.ts')

// RPM curve: a linear run-up 1000 -> 3000 rpm between t = 0 and 2 s
const rpmT = [0, 1, 2], rpm = [1000, 2000, 3000]
const r = M.rpmAtTimes([-0.5, 0, 0.5, 1.5, 2, 2.5], rpmT, rpm)
check('RPM between the points is linear, null outside the curve', JSON.stringify(r) === JSON.stringify([null, 1000, 1500, 2500, 3000, null]), r)

// A metric equal to rpm / 1000 every 10 ms. Step 1500 holds 1250 ... 1740 rpm (50 samples, mean 1495 rpm);
// the end steps hold half a step each (1000 ... 1240 and 2750 ... 3000)
const t = Array.from({ length: 201 }, (_, i) => i / 100)
const v = t.map((x) => (1000 + 1000 * x) / 1000)
const axis = [1000, 1500, 2000, 2500, 3000]
const b = M.metricByRpm(t, v, rpmT, rpm, axis, 500, 'sone')
check('each step holds the samples of its RPM range', b.count.reduce((a, c) => a + c, 0) === 201 && b.count.join() === '25,50,50,50,26', b.count)
check('step means', [1.12, 1.495, 1.995, 2.495, 2.875].every((m, k) => close(b.mean[k], m, 1e-9)), b.mean)
check('step maxima', close(b.max[1], 1.74, 1e-9) && close(b.max[4], 3.0, 1e-9), b.max)

// Decibels are averaged as energies: 60 and 70 dB in one step give 67.40 dB, not 65
const d = M.metricByRpm([0.1, 0.2], [60, 70], [0, 1], [1000, 1000], [1000], 100, 'dB(A)')
check('dB unit: energy mean', close(d.mean[0], 10 * Math.log10((1e6 + 1e7) / 2), 1e-9), d.mean)
check('isDecibel', M.isDecibel('dB SPL') && M.isDecibel('dBFS') && !M.isDecibel('sone') && !M.isDecibel('acum') && !M.isDecibel(undefined))

// Missing values and steps without samples
const e = M.metricByRpm([0.1, 0.2, 0.3], [1, null, NaN], [0, 1], [1000, 1000], [1000, 2000], 1000, 'sone')
check('null and NaN values are skipped; an empty step is null', e.count[0] === 1 && e.mean[0] === 1 && e.mean[1] === null && e.max[1] === null, e)
done()
