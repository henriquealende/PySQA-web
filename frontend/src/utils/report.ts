/**
 * The analysis report (issue #52): one self-contained HTML file (styles and chart images inside), readable in any browser
 * and printable to PDF from it. Pure: the browser part (collecting the data, capturing the charts, saving, printing) is
 * `api/report.ts`; the texts arrive already translated, so the same code writes Portuguese and English reports.
 *
 * Tested by dev-tests/test_report.js (escaping, structure, the light theme of the charts, the logo filter).
 */

import { themeColor } from './chartTheme'
import { assignColors, FILE_COLORS, FILE_DASH } from './compare'

export type Cell = string | number | null | undefined

export type ReportBlock =
  | { kind: 'heading'; text: string }
  | { kind: 'text'; text: string; muted?: boolean }
  | { kind: 'kv'; title?: string; rows: [string, string][] }
  | { kind: 'table'; title?: string; head: string[]; rows: Cell[][]; note?: string; numeric?: boolean[]; marks?: (('pass' | 'fail' | null)[] | null)[] }
  | { kind: 'image'; title?: string; src: string; alt: string; width?: number; height?: number }
  | { kind: 'legend'; items: { label: string; color: string; dashed?: boolean }[] }

export interface ReportDoc {
  lang: 'pt' | 'en'
  title: string
  subtitle?: string
  author?: string
  organisation?: string
  notes?: string
  logo?: string | null           // data URL of a PNG, JPEG, GIF or WebP image; anything else is dropped
  generated: string              // date and time, already formatted
  footer: string                 // "PySQA Web 0.6.0 ..."
  labels: { author: string; organisation: string; date: string; notes: string; page: string }
  blocks: ReportBlock[]
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

/** Text safe inside HTML elements and attribute values. */
export const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c])

/** Only raster images given as data URLs: an SVG could carry a script, a link would make the file depend on the network. */
export function isSafeImage(src: unknown): src is string {
  return typeof src === 'string' && /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/.test(src)
}

/** A number for a table cell, in the report's language; text is kept as it is. */
export function cellText(v: Cell, locale: string): string {
  if (v == null || v === '') return '–'
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return '–'
    const a = Math.abs(v)
    const d = a === 0 ? 0 : a >= 1000 ? 0 : a >= 100 ? 1 : a >= 10 ? 2 : a >= 1 ? 3 : 4
    return v.toLocaleString(locale, { minimumFractionDigits: 0, maximumFractionDigits: d })
  }
  return v
}

/** Paragraphs from plain text: blank lines split them, single newlines become line breaks. */
const paragraphs = (text: string, cls = '') =>
  text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => `<p${cls ? ` class="${cls}"` : ''}>${esc(p).replace(/\n/g, '<br>')}</p>`).join('\n')

function blockHtml(b: ReportBlock, locale: string): string {
  switch (b.kind) {
    case 'heading':
      return `<h2>${esc(b.text)}</h2>`
    case 'text':
      return paragraphs(b.text, b.muted ? 'muted' : '')
    case 'kv':
      return `<section class="block">${b.title ? `<h3>${esc(b.title)}</h3>` : ''}<table class="kv"><tbody>${
        b.rows.map(([k, v]) => `<tr><th scope="row">${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table></section>`
    case 'table': {
      const numeric = b.numeric ?? b.head.map((_, j) => j > 0 && b.rows.some((r) => typeof r[j] === 'number'))
      const cls = (j: number) => (numeric[j] ? ' class="num"' : '')
      const mark = (i: number, j: number) => {
        const m = b.marks?.[j]?.[i]
        const c = [numeric[j] ? 'num' : '', m === 'pass' || m === 'fail' ? m : ''].filter(Boolean).join(' ')
        return c ? ` class="${c}"` : ''
      }
      const wide = b.head.length > 7 ? ' wide' : ''
      return `<section class="block">${b.title ? `<h3>${esc(b.title)}</h3>` : ''}<table class="data${wide}"><thead><tr>${
        b.head.map((h, j) => `<th${cls(j)}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${
        b.rows.map((r, i) => `<tr>${b.head.map((_, j) => `<td${mark(i, j)}>${esc(cellText(r[j], locale))}</td>`).join('')}</tr>`).join('')
      }</tbody></table>${b.note ? `<p class="note">${esc(b.note)}</p>` : ''}</section>`
    }
    case 'legend':
      return `<p class="legend">${b.items.map((it) => `<span class="key"><span class="swatch${it.dashed ? ' dashed' : ''}" style="border-color:${
        /^#[0-9a-fA-F]{3,8}$/.test(it.color) ? it.color : '#1d2733'}"></span>${esc(it.label)}</span>`).join('')}</p>`
    case 'image':
      if (!isSafeImage(b.src)) return ''
      return `<figure class="block">${b.title ? `<figcaption>${esc(b.title)}</figcaption>` : ''}<img src="${b.src}" alt="${esc(b.alt)}"${
        b.width && b.height ? ` width="${Math.round(b.width)}" height="${Math.round(b.height)}"` : ''}></figure>`
  }
}

const CSS = `
*{box-sizing:border-box}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;background:#eef1f4;color:#1d2733;font:14px/1.45 Inter,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
.page{max-width:820px;margin:24px auto;background:#fff;padding:40px 48px;border-radius:6px;box-shadow:0 1px 4px rgba(0,0,0,.08)}
header{display:flex;align-items:flex-start;gap:24px;border-bottom:3px solid #50b89e;padding-bottom:16px;margin-bottom:20px}
header .titles{flex:1;min-width:0}
header img.logo{max-height:64px;max-width:200px;object-fit:contain}
h1{font-size:22px;margin:0 0 4px;line-height:1.25}
.subtitle{color:#4a5a6a;margin:0 0 8px}
.meta-line{color:#5b6b7b;font-size:12px;margin:2px 0}
h2{font-size:16px;margin:28px 0 10px;padding-bottom:4px;border-bottom:1px solid #d9e0e6;color:#183a33}
h3{font-size:13px;margin:16px 0 6px;color:#34495e}
p{margin:6px 0}
.muted,.note{color:#5b6b7b;font-size:12px}
.block{margin:10px 0 16px;break-inside:avoid;page-break-inside:avoid}
table{border-collapse:collapse;width:100%;font-size:12px}
table.data th,table.data td{border-bottom:1px solid #e3e8ec;padding:4px 6px;text-align:left;vertical-align:top;overflow-wrap:break-word}
table.data td{overflow-wrap:anywhere}
table.data.wide{font-size:11px}
table.data.wide th,table.data.wide td{padding:3px 4px}
table.data thead th{background:#f2f6f5;color:#183a33;font-weight:600;border-bottom:2px solid #c9d8d4}
table.kv th{width:34%;text-align:left;font-weight:600;color:#34495e;padding:3px 8px 3px 0;vertical-align:top}
table.kv td{padding:3px 0;word-break:break-word}
table.kv tr+tr th,table.kv tr+tr td{border-top:1px solid #eef1f4}
.num{text-align:right!important;font-variant-numeric:tabular-nums}
td.num{white-space:nowrap}
.pass{background:#e3f4ee;color:#145c45}
.fail{background:#fbe5e1;color:#8c2a17}
figure{margin:12px 0 18px;text-align:center}
figure img{max-width:100%;height:auto;border:1px solid #e3e8ec;border-radius:4px}
figcaption{font-size:12px;font-weight:600;color:#34495e;text-align:left;margin-bottom:6px}
.legend{display:flex;flex-wrap:wrap;gap:6px 18px;font-size:12px;margin:4px 0 10px}
.legend .key{display:inline-flex;align-items:center;gap:6px}
.swatch{display:inline-block;width:26px;border-top:3px solid}
.swatch.dashed{border-top-style:dashed}
footer{margin-top:28px;padding-top:10px;border-top:1px solid #d9e0e6;color:#7a8896;font-size:11px}
@page{size:A4;margin:14mm 12mm}
@media print{body{background:#fff}.page{margin:0;max-width:none;padding:0;box-shadow:none;border-radius:0}h2{break-after:avoid;page-break-after:avoid}}
`

/** The whole report as one HTML document (UTF-8, no external resources). */
export function renderReportHtml(doc: ReportDoc): string {
  const locale = doc.lang === 'pt' ? 'pt-BR' : 'en-US'
  const line = (label: string, value?: string) => (value && value.trim() ? `<p class="meta-line"><strong>${esc(label)}:</strong> ${esc(value.trim())}</p>` : '')
  const logo = isSafeImage(doc.logo) ? `<img class="logo" src="${doc.logo}" alt="">` : ''
  return `<!DOCTYPE html>
<html lang="${doc.lang === 'pt' ? 'pt-BR' : 'en'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="${esc(doc.footer)}">
<title>${esc(doc.title)}</title>
<style>${CSS}</style>
</head>
<body>
<div class="page">
<header>
<div class="titles">
<h1>${esc(doc.title)}</h1>
${doc.subtitle ? `<p class="subtitle">${esc(doc.subtitle)}</p>` : ''}
${line(doc.labels.author, doc.author)}
${line(doc.labels.organisation, doc.organisation)}
${line(doc.labels.date, doc.generated)}
</div>
${logo}
</header>
${doc.notes && doc.notes.trim() ? `<section class="block"><h3>${esc(doc.labels.notes)}</h3>${paragraphs(doc.notes)}</section>` : ''}
${doc.blocks.map((b) => blockHtml(b, locale)).join('\n')}
<footer>${esc(doc.footer)}</footer>
</div>
</body>
</html>
`
}

/**
 * Provenance rows numbered per file ("File 1", "Sample rate 1", ... "File 2" ...) as one table with a row per file; the other rows stay
 * label/value pairs. Without numbered rows (one file) nothing is grouped.
 */
export function groupNumberedRows(rows: [string, string][]): { head: string[]; table: string[][]; rest: [string, string][] } | null {
  const re = /^(.*\S) (\d+)$/
  const numbered = rows.filter(([k]) => re.test(k))
  const nums = [...new Set(numbered.map(([k]) => Number(k.match(re)![2])))]
  if (nums.length < 2) return null
  const head: string[] = []
  numbered.forEach(([k]) => { const b = k.match(re)![1]; if (!head.includes(b)) head.push(b) })
  const table = nums.sort((a, b) => a - b).map((n) => head.map((h) => rows.find(([k]) => k === `${h} ${n}`)?.[1] ?? ''))
  return { head, table, rest: rows.filter(([k]) => !re.test(k)) }
}

// ─── Charts on paper ─────────────────────────────────────────────────────────────────────────────────────────────────

const LIGHT_TEXT = '#1d2733'
const LIGHT_GRID = '#dde3e8'

/** True for a colour that would vanish on white paper (white, the app's near-white text, light greys). */
export function isPale(color: unknown): boolean {
  if (typeof color !== 'string') return false
  const c = color.trim().toLowerCase()
  if (c === 'white') return true
  let r: number, g: number, b: number
  const hex = c.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/)
  const rgb = c.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/)
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split('').map((x) => x + x).join('') : hex[1]
    r = parseInt(h.slice(0, 2), 16); g = parseInt(h.slice(2, 4), 16); b = parseInt(h.slice(4, 6), 16)
  } else if (rgb) {
    r = +rgb[1]; g = +rgb[2]; b = +rgb[3]
  } else return false
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 200
}

const darkIfPale = (c: unknown) => (isPale(c) ? LIGHT_TEXT : c)

type Obj = Record<string, any>

function lightAxis(ax: Obj | undefined): Obj | undefined {
  if (!ax || typeof ax !== 'object') return ax
  const title = ax.title && typeof ax.title === 'object' ? { ...ax.title, font: { ...(ax.title.font ?? {}), color: LIGHT_TEXT } } : ax.title
  return { ...ax, color: '#3b4a59', gridcolor: LIGHT_GRID, zerolinecolor: '#b9c4cd', linecolor: '#9aa7b2', tickfont: { ...(ax.tickfont ?? {}), color: '#3b4a59' }, title }
}

/**
 * The figure of a chart drawn again for white paper: white background, dark text and light grid; a trace, shape or
 * annotation drawn in white or a pale grey (meant for the dark screen) becomes dark. The data and the other colours stay.
 */
export function lightFigure(data: Obj[], layout: Obj): { data: Obj[]; layout: Obj } {
  const out: Obj = {
    ...layout,
    paper_bgcolor: '#ffffff',
    plot_bgcolor: '#ffffff',
    font: { ...(layout.font ?? {}), color: LIGHT_TEXT },
    legend: layout.legend ? { ...layout.legend, bgcolor: 'rgba(255,255,255,0.85)', font: { ...(layout.legend.font ?? {}), color: LIGHT_TEXT } } : layout.legend,
    hoverlabel: undefined,
    modebar: undefined,
  }
  if (layout.title && typeof layout.title === 'object') out.title = { ...layout.title, font: { ...(layout.title.font ?? {}), color: LIGHT_TEXT } }
  for (const k of Object.keys(layout)) if (/^(xaxis|yaxis)\d*$/.test(k)) out[k] = lightAxis(layout[k])
  if (Array.isArray(layout.annotations)) {
    out.annotations = layout.annotations.map((a: Obj) => ({ ...a, font: a.font ? { ...a.font, color: darkIfPale(a.font.color) } : a.font, bgcolor: isPale(a.bgcolor) ? undefined : a.bgcolor }))
  }
  if (Array.isArray(layout.shapes)) {
    out.shapes = layout.shapes.map((s: Obj) => (s.line ? { ...s, line: { ...s.line, color: darkIfPale(s.line.color) } } : s))
  }
  const lightData = data.map((tr) => {
    const t: Obj = { ...tr }
    if (tr.line) t.line = { ...tr.line, color: darkIfPale(tr.line.color) }
    if (tr.marker) t.marker = { ...tr.marker, color: Array.isArray(tr.marker.color) ? tr.marker.color : darkIfPale(tr.marker.color) }
    if (tr.textfont) t.textfont = { ...tr.textfont, color: darkIfPale(tr.textfont.color) }
    if (tr.colorbar) t.colorbar = { ...tr.colorbar, tickfont: { ...(tr.colorbar.tickfont ?? {}), color: LIGHT_TEXT }, title: tr.colorbar.title && typeof tr.colorbar.title === 'object' ? { ...tr.colorbar.title, font: { ...(tr.colorbar.title.font ?? {}), color: LIGHT_TEXT } } : tr.colorbar.title }
    return t
  })
  return { data: lightData, layout: out }
}

/** The legend above the charts: each shown file (A first) with the colour and dash its curves have on the page and in the captured chart (#294). */
export function fileLegend(listOrder: string[], shown: { id: string; label: string }[], theme: 'light' | 'dark'): { label: string; color: string; dashed: boolean }[] {
  const slots = assignColors(listOrder, shown.map((f) => f.id))
  return shown.map((f) => {
    const slot = slots[f.id] ?? 0
    return { label: f.label, color: darkIfPale(themeColor(FILE_COLORS[slot], theme)) as string, dashed: FILE_DASH[slot] === 'dash' }
  })
}

/** File name from the report title: letters, digits, dashes; never empty. */
export function reportFileName(title: string, ext = 'html'): string {
  const base = title.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80)
  return `${base || 'pysqa-report'}.${ext}`
}
