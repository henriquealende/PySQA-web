// Findings of the usability review of Post-Processing (#343-#347) that can be checked without a browser. Run from frontend/: node ../dev-tests/test_pp_usability.js
const fs = require('fs'), path = require('path')
const { loadTs, check, done } = require('./ts_load')
const root = path.join(__dirname, '../frontend')
const src = (f) => fs.readFileSync(path.join(root, f), 'utf8')

// #344: the rows of the spectrogram for the height it is drawn at
const { poolRows, lineOfRow } = loadTs('utils/poolRows.ts')
const f = Array.from({ length: 1025 }, (_, i) => i * 48000 / 2048)
const line = 128                                                            // 3000 Hz
const z = f.map((_, i) => [i === line ? -20 : -90, i === line ? -21 : -90])
for (const px of [200, 280, 600]) for (const log of [true, false]) {
  const p = poolRows(f, z, px, log)
  const r = p.z.findIndex((row) => row[0] === -20)
  check(`${px} px ${log ? 'log' : 'linear'}: the 3 kHz line is drawn and read at 3000 Hz`, r >= 0 && f[lineOfRow(p, z, r, 0)] === 3000, r >= 0 ? p.f[r] : 'lost')
  check(`${px} px ${log ? 'log' : 'linear'}: at most a row per pixel, ascending, every line in one row`, p.f.length <= px + 1 && p.f.every((v, i) => !i || v > p.f[i - 1])
    && p.from[0] === (log ? 1 : 0) && p.from[p.from.length - 1] === f.length && p.from.length === p.f.length + 1, p.f.length)
}
const zoomed = poolRows(f, z, 280, true, [2500, 3500])
check('zoomed: the lines of the band one by one', zoomed.f.includes(3000) && zoomed.f.length > 40 && zoomed.f[0] > 2400 && zoomed.f[zoomed.f.length - 1] < 3600, zoomed.f.length)
check('nothing to draw: no rows', poolRows([], [], 280, true).f.length === 0 && poolRows([0], [[1]], 280, true).f.length === 0)
check('empty cells do not hide a value', poolRows([100, 100.01, 9000], [[null], [-5], [-9]], 100, true).z[0][0] === -5)

// #343: Plotly must work the axes out again on every redraw
check('every figure carries a new datarevision (#343)', /datarevision: \+\+revision/.test(src('src/components/Plot.tsx')))

// #347: one definition of "phone" in the three places that need it
const { PHONE } = loadTs('utils/phone.ts')
check('phone: the media query of the stylesheet is the same', src('src/index.css').includes(`@media ${PHONE} {`), PHONE)
const m = PHONE.match(/max-width: (\d+)px\), \(max-width: (\d+)px\) and \(max-height: (\d+)px/)
const up = `(min-width: ${+m[2] + 1}px), (min-width: ${+m[1] + 1}px) and (min-height: ${+m[3] + 1}px)`
check('phone: `sm` of Tailwind and the desktop rules are its opposite', src('tailwind.config.js').includes(`'${up}'`) && src('src/index.css').includes(`@media ${up} {`), up)

// #345: no percentage of a level
const card = src('src/components/plot/ResultCard.tsx')
check('the result card gives no Δ % in dB (#345)', /const inDb = \/\^dB\/\.test\(unit\)/.test(card) && (card.match(/!inDb/g) || []).length >= 7, (card.match(/!inDb/g) || []).length)
done()
