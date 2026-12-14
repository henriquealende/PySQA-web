// The report as a PDF file (issue #101): utils/reportPdf.ts lays out the same ReportDoc as the HTML report with jsPDF.
// Structure of the file (pages, embedded font, images, page footer), the image filter and the chart size rule.
// The text itself is checked by pdftotext when it is installed (not needed in CI).
const fs = require('fs'), path = require('path'), zlib = require('zlib'), os = require('os'), { execFileSync } = require('child_process')
const { loadTs, check, done } = require('./ts_load')
const P = loadTs('utils/reportPdf.ts')
const fontDir = path.resolve(__dirname, '..', 'frontend', 'src', 'assets', 'fonts')
const fonts = {
  regular: fs.readFileSync(path.join(fontDir, 'DejaVuSans-subset.ttf')).toString('base64'),
  bold: fs.readFileSync(path.join(fontDir, 'DejaVuSans-Bold-subset.ttf')).toString('base64'),
}

// a real 4×2 PNG (RGB), written here so the test needs no image file
function png(w, h) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]) }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2
  const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw[y * (w * 3 + 1) + 1 + x * 3] = (x * 60) & 255
  return 'data:image/png;base64,' + Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]).toString('base64')
}
const PNG = png(4, 2)

check('PNG and JPEG embedded as they are', P.pdfImageFormat(PNG) === 'PNG' && P.pdfImageFormat('data:image/jpeg;base64,AAAA') === 'JPEG')
check('WebP / GIF need converting', P.pdfImageFormat('data:image/webp;base64,AAAA') === null && P.pdfImageFormat('data:image/gif;base64,AAAA') === null)
check('SVG and links refused', P.pdfImageFormat('data:image/svg+xml;base64,PHN2Zz4=') === null && P.pdfImageFormat('https://x/y.png') === null)
const s = P.chartSize(724, 362, 700)
check('a chart as wide as the HTML column fills the PDF column', Math.abs(s.w - 527.28) < 0.01 && Math.abs(s.h - s.w / 2) < 0.01, JSON.stringify(s))
const tall = P.chartSize(724, 2000, 600)
check('a very tall chart is scaled down to fit a page', Math.abs(tall.h - 600) < 1e-9 && tall.w < 527, JSON.stringify(tall))

const rows = Array.from({ length: 90 }, (_, i) => [`arquivo_${i}.wav`, 10 + i / 7, i % 3 ? 'ok' : null])
const doc = {
  lang: 'pt', title: 'Relatório de ensaio — compressor Δ', subtitle: '3 arquivos · Loudness ISO 532-1', author: 'Fulano', organisation: 'Laboratório',
  notes: 'Primeira linha\nsegunda linha\n\nOutro parágrafo com µ, ≥, ×, ç, ã.', logo: PNG, generated: '14/12/2026 10:00', footer: 'Gerado por PySQA Web 0.6.0. Os números vêm do mesmo cálculo.',
  labels: { author: 'Autor', organisation: 'Organização', date: 'Data', notes: 'Observações', page: 'Página' },
  blocks: [
    { kind: 'heading', text: 'Resultados' },
    { kind: 'table', title: 'Valores globais', head: ['Arquivo', 'N (sone)', 'Estado'], rows, marks: [null, rows.map((_, i) => (i % 2 ? 'pass' : 'fail')), null], note: 'N5 do ISO 532-1.' },
    { kind: 'legend', items: [{ label: 'A: base.wav', color: '#50b89e' }, { label: 'B: outro.wav', color: '#ed693b', dashed: true }] },
    { kind: 'image', title: 'Loudness × tempo', src: png(8, 4), alt: 'x', width: 720, height: 360 },
    { kind: 'image', src: 'data:image/svg+xml;base64,PHN2Zz4=', alt: 'refused' },
    { kind: 'kv', title: 'Proveniência', rows: [['Versão', '0.6.0'], ['Calibração', '50 mV/Pa']] },
    { kind: 'text', text: 'Texto final.', muted: true },
  ],
}
const buf = Buffer.from(P.renderReportPdf(doc, fonts))
const head = buf.subarray(0, 5).toString('latin1')
check('a PDF file', head === '%PDF-', head)
const raw = buf.toString('latin1')
const pages = (raw.match(/\/Type \/Page\b(?!s)/g) || []).length
check('the long table continues on more pages', pages >= 3, `pages=${pages}`)
check('the font is embedded (TrueType)', /\/FontFile2/.test(raw))
check('the images are embedded (logo + chart, not the SVG)', (raw.match(/\/Subtype \/Image/g) || []).length === 2)
check('document title in the metadata', raw.includes('/Title'))
check('size reasonable (fonts subset)', buf.length < 400_000, `${buf.length} bytes`)

let pdftotext = null
try { execFileSync('pdftotext', ['-v'], { stdio: 'ignore' }); pdftotext = true } catch { pdftotext = false }
if (pdftotext) {
  const f = path.join(os.tmpdir(), `pysqa_report_${process.pid}.pdf`)
  fs.writeFileSync(f, buf)
  const txt = execFileSync('pdftotext', ['-layout', f, '-']).toString('utf8')
  fs.unlinkSync(f)
  check('text: title with Δ and dash', txt.includes('Relatório de ensaio — compressor Δ'))
  check('text: symbols and accents', txt.includes('µ, ≥, ×, ç, ã'))
  check('text: numbers in pt-BR', txt.includes('10,14') && !txt.includes('10.14'))
  check('text: header row repeated on the next page', (txt.match(/N \(sone\)/g) || []).length >= 2)
  check('text: page footer "Página x / y"', txt.includes(`Página 1 / ${pages}`) && txt.includes(`Página ${pages} / ${pages}`))
} else console.log('SKIP  text checks (pdftotext not installed)')
if (process.env.PDF_OUT) fs.writeFileSync(process.env.PDF_OUT, buf)
done()
