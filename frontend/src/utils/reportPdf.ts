/**
 * The analysis report as a PDF file (issue #101), written in the browser from the same `ReportDoc` as the HTML file
 * (`utils/report.ts`), so phones get a file to download instead of the print dialog. A4, real text (selectable,
 * searchable), tables that continue on the next page with their header row, charts as images, and a footer with
 * "Page x / y" on every page.
 *
 * jsPDF and jspdf-autotable (both MIT); the font is DejaVu Sans (Bitstream Vera licence, see assets/fonts/LICENSE_DEJAVU),
 * cut down to Latin, Greek and the symbols the reports use, so Δ, ≥, ×, µ and accents come out right. The browser part
 * (fetching the fonts, the download) is `api/report.ts`; this module only lays the document out, and runs under Node
 * for dev-tests/test_report_pdf.js.
 */
import { jsPDF } from 'jspdf'
import { autoTable } from 'jspdf-autotable'
import { cellText, isSafeImage, type ReportBlock, type ReportDoc } from './report'

export interface PdfFonts { regular: string; bold: string }   // the two TTF files, base64

const FONT = 'DejaVu'
const PAGE_W = 595.28, PAGE_H = 841.89                 // A4 in points
const ML = 34, MR = 34, MT = 40, MB = 58                // margins (12 mm at the sides, room for the footer below)
const W = PAGE_W - ML - MR                              // text column
const HTML_COLUMN = 724                                 // CSS px of the HTML report's column: charts keep the same share of it

const C = {
  text: '#1d2733', muted: '#5b6b7b', sub: '#4a5a6a', heading: '#183a33', h3: '#34495e', rule: '#50b89e', line: '#d9e0e6',
  rowLine: '#e3e8ec', headFill: '#f2f6f5', headLine: '#c9d8d4', passFill: '#e3f4ee', passText: '#145c45', failFill: '#fbe5e1', failText: '#8c2a17',
}

/** "png" / "jpeg" for an image jsPDF can embed as it is; anything else (GIF, WebP) must be converted first. */
export function pdfImageFormat(src: unknown): 'PNG' | 'JPEG' | null {
  if (!isSafeImage(src)) return null
  const m = src.match(/^data:image\/(png|jpeg);/)
  return m ? (m[1] === 'png' ? 'PNG' : 'JPEG') : null
}

/** Width and height (points) of a chart in the PDF: the same share of the column as in the HTML report, never taller than `maxH`. */
export function chartSize(width: number | undefined, height: number | undefined, maxH: number): { w: number; h: number } {
  const cw = width && width > 0 ? width : HTML_COLUMN
  const ch = height && height > 0 ? height : cw * 0.5
  let w = Math.min(W, cw * (W / HTML_COLUMN))
  let h = w * (ch / cw)
  if (h > maxH) { w *= maxH / h; h = maxH }
  return { w, h }
}

/** The report as PDF bytes. */
export function renderReportPdf(doc: ReportDoc, fonts: PdfFonts): ArrayBuffer {
  const pdf = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'portrait', compress: true })
  pdf.addFileToVFS('DejaVuSans.ttf', fonts.regular)
  pdf.addFont('DejaVuSans.ttf', FONT, 'normal')
  pdf.addFileToVFS('DejaVuSans-Bold.ttf', fonts.bold)
  pdf.addFont('DejaVuSans-Bold.ttf', FONT, 'bold')
  pdf.setProperties({ title: doc.title, subject: doc.subtitle ?? '', author: doc.author ?? '', creator: doc.footer.split('.')[0] })
  pdf.setLanguage(doc.lang === 'pt' ? 'pt-BR' : 'en-US')
  const locale = doc.lang === 'pt' ? 'pt-BR' : 'en-US'

  let y = MT
  const bottom = PAGE_H - MB
  const newPage = () => { pdf.addPage(); y = MT }
  const ensure = (h: number) => { if (y + h > bottom && y > MT) newPage() }
  const font = (size: number, bold = false, color = C.text) => { pdf.setFont(FONT, bold ? 'bold' : 'normal'); pdf.setFontSize(size); pdf.setTextColor(color) }
  const lineH = (size: number) => size * 1.35

  /** Lines of text at the cursor, wrapped to `width`, moving to a new page between lines when needed. */
  const write = (text: string, size: number, opts: { bold?: boolean; color?: string; x?: number; width?: number } = {}) => {
    font(size, opts.bold, opts.color)
    const lines: string[] = pdf.splitTextToSize(text, opts.width ?? W)
    for (const ln of lines) {
      ensure(lineH(size))
      pdf.text(ln, opts.x ?? ML, y + size)        // y is the top of the line
      y += lineH(size)
    }
  }
  const paragraphs = (text: string, size: number, color = C.text) => {
    text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).forEach((p, i) => { if (i) y += size * 0.5; write(p, size, { color }) })
  }
  const h3 = (text: string) => { ensure(60); y += 6; write(text, 9.5, { bold: true, color: C.h3 }); y += 3 }

  // ── header: title, subtitle, author / organisation / date, logo on the right, a teal rule ──
  let logoW = 0, logoH = 0
  const logoFmt = pdfImageFormat(doc.logo)
  if (logoFmt) {
    try {
      const p = pdf.getImageProperties(doc.logo as string)
      const s = Math.min(150 / p.width, 48 / p.height)
      logoW = p.width * s; logoH = p.height * s
      pdf.addImage(doc.logo as string, logoFmt, ML + W - logoW, y, logoW, logoH, undefined, 'FAST')
    } catch { logoW = logoH = 0 }   // an image jsPDF cannot read is left out, as in the HTML
  }
  const titleW = logoW ? W - logoW - 16 : W
  const top = y
  write(doc.title, 17, { bold: true, width: titleW })
  if (doc.subtitle) { y += 2; write(doc.subtitle, 10.5, { color: C.sub, width: titleW }) }
  y += 4
  for (const [label, value] of [[doc.labels.author, doc.author], [doc.labels.organisation, doc.organisation], [doc.labels.date, doc.generated]] as const) {
    if (!value || !value.trim()) continue
    font(8.5, true, C.muted)
    const lw = pdf.getTextWidth(`${label}: `)
    pdf.text(`${label}: `, ML, y + 8.5)
    font(8.5, false, C.muted)
    const lines: string[] = pdf.splitTextToSize(value.trim(), titleW - lw)
    lines.forEach((ln, i) => pdf.text(ln, ML + lw, y + 8.5 + i * lineH(8.5)))
    y += lines.length * lineH(8.5) + 1
  }
  y = Math.max(y, top + logoH) + 8
  pdf.setDrawColor(C.rule); pdf.setLineWidth(2.2); pdf.line(ML, y, ML + W, y)
  y += 16

  if (doc.notes && doc.notes.trim()) { h3(doc.labels.notes); paragraphs(doc.notes, 9.5); y += 8 }

  doc.blocks.forEach((b, i) => block(b, doc.blocks[i + 1]))

  // ── footer on every page ──
  const n = pdf.getNumberOfPages()
  for (let i = 1; i <= n; i++) {
    pdf.setPage(i)
    pdf.setDrawColor(C.line); pdf.setLineWidth(0.6); pdf.line(ML, PAGE_H - MB + 14, ML + W, PAGE_H - MB + 14)
    font(7.5, false, '#7a8896')
    const pageText = `${doc.labels.page} ${i} / ${n}`
    const pw = pdf.getTextWidth(pageText)
    pdf.text(pageText, ML + W - pw, PAGE_H - MB + 26)
    const lines: string[] = pdf.splitTextToSize(doc.footer, W - pw - 20)
    lines.slice(0, 3).forEach((ln, k) => pdf.text(ln, ML, PAGE_H - MB + 26 + k * 9.5))
  }
  return pdf.output('arraybuffer')

  function tableBase() {
    return {
      startY: y,
      margin: { left: ML, right: MR, top: MT, bottom: MB },
      rowPageBreak: 'avoid' as const,
      styles: { font: FONT, fontStyle: 'normal' as const, textColor: C.text, overflow: 'linebreak' as const, lineColor: C.rowLine, lineWidth: { bottom: 0.5 } },
    }
  }
  function afterTable() { y = ((pdf as any).lastAutoTable?.finalY ?? y) + 10 }

  /** Room the start of a block needs on the page: a heading is kept with it (a whole chart, or a few lines). */
  function startHeight(b: ReportBlock | undefined): number {
    if (b?.kind === 'image' && pdfImageFormat(b.src)) return (b.title ? lineH(9) + 4 : 0) + chartSize(b.width, b.height, bottom - MT - 60).h
    return 60
  }

  function block(b: ReportBlock, next?: ReportBlock) {
    switch (b.kind) {
      case 'heading': {
        ensure(30 + startHeight(next))               // a heading never ends a page alone
        y += 12
        write(b.text, 12.5, { bold: true, color: C.heading })
        pdf.setDrawColor(C.line); pdf.setLineWidth(0.6); pdf.line(ML, y + 1, ML + W, y + 1)
        y += 9
        return
      }
      case 'text':
        paragraphs(b.text, b.muted ? 8.5 : 9.5, b.muted ? C.muted : C.text)
        y += 6
        return
      case 'kv': {
        if (b.title) h3(b.title)
        else ensure(30)
        autoTable(pdf, {
          ...tableBase(),
          body: b.rows.map(([k, v]) => [k, v]),
          theme: 'plain',
          styles: { ...tableBase().styles, fontSize: 8.5, cellPadding: { top: 2.5, bottom: 2.5, left: 0, right: 8 }, lineColor: '#eef1f4' },
          columnStyles: { 0: { fontStyle: 'bold', textColor: C.h3, cellWidth: W * 0.34 } },
        })
        afterTable()
        return
      }
      case 'table': {
        if (b.title) h3(b.title)
        else ensure(40)
        const numeric = b.numeric ?? b.head.map((_, j) => j > 0 && b.rows.some((r) => typeof r[j] === 'number'))
        const wide = b.head.length > 7
        autoTable(pdf, {
          ...tableBase(),
          head: [b.head],
          body: b.rows.map((r) => b.head.map((_, j) => cellText(r[j], locale))),
          theme: 'plain',
          showHead: 'everyPage',
          styles: { ...tableBase().styles, fontSize: wide ? 7 : 8, cellPadding: wide ? 2.5 : 3.5 },
          headStyles: { fontStyle: 'bold', fillColor: C.headFill, textColor: C.heading, lineColor: C.headLine, lineWidth: { bottom: 1.2 } },
          didParseCell: (d: any) => {
            const j = d.column.index
            if (numeric[j]) d.cell.styles.halign = 'right'
            if (d.section !== 'body') return
            const m = b.marks?.[j]?.[d.row.index]
            if (m === 'pass') { d.cell.styles.fillColor = C.passFill; d.cell.styles.textColor = C.passText }
            if (m === 'fail') { d.cell.styles.fillColor = C.failFill; d.cell.styles.textColor = C.failText }
          },
        })
        afterTable()
        if (b.note) { y -= 4; write(b.note, 8, { color: C.muted }); y += 6 }
        return
      }
      case 'image': {
        const fmt = pdfImageFormat(b.src)
        if (!fmt) return
        const cap = b.title ? lineH(9) + 4 : 0
        const { w, h } = chartSize(b.width, b.height, bottom - MT - cap)
        ensure(cap + h)
        if (b.title) { write(b.title, 9, { bold: true, color: C.h3 }); y += 4 }
        try { pdf.addImage(b.src, fmt, ML + (W - w) / 2, y, w, h, undefined, 'FAST') } catch { return }
        pdf.setDrawColor(C.rowLine); pdf.setLineWidth(0.5); pdf.rect(ML + (W - w) / 2, y, w, h)
        y += h + 12
        return
      }
      case 'legend': {
        font(8.5)
        let x = ML
        ensure(14)
        for (const it of b.items) {
          const tw = pdf.getTextWidth(it.label)
          if (x > ML && x + 24 + tw > ML + W) { x = ML; y += 13; ensure(14) }
          const color = /^#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?$/.test(it.color) ? it.color : C.text
          pdf.setDrawColor(color); pdf.setLineWidth(2.2)
          if (it.dashed) pdf.setLineDashPattern([4, 2.5], 0)
          pdf.line(x, y + 5.5, x + 18, y + 5.5)
          pdf.setLineDashPattern([], 0)
          font(8.5)
          pdf.text(it.label, x + 23, y + 8.5)
          x += 23 + tw + 16
        }
        y += 18
        return
      }
    }
  }
}
