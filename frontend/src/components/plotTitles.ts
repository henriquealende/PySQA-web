// Converts the short form of Plotly titles (`title: 'text'`, removed in Plotly 3) into `title: { text }`. Pure, so it can be tested under Node.
type Obj = Record<string, any>

const fixTitle = (o: Obj | undefined): Obj | undefined => {
  if (!o || typeof o !== 'object') return o
  const t = o.title
  return typeof t === 'string' || typeof t === 'number' ? { ...o, title: { text: String(t) } } : o
}

const AXIS = /^(xaxis|yaxis)\d*$/

export function normalizeTitles<T extends Obj | undefined>(layout: T): T {
  if (!layout) return layout
  let out: Obj | null = null
  const set = (k: string, v: any) => { if (v !== layout[k]) { out = out ?? { ...layout }; out[k] = v } }
  set('title', typeof layout.title === 'string' ? { text: layout.title } : layout.title)
  for (const k of Object.keys(layout)) {
    if (AXIS.test(k)) set(k, fixTitle(layout[k]))
    else if (/^coloraxis\d*$/.test(k) && layout[k]?.colorbar) {
      const cb = fixTitle(layout[k].colorbar)
      if (cb !== layout[k].colorbar) set(k, { ...layout[k], colorbar: cb })
    }
  }
  return (out ?? layout) as T
}

export function normalizeTraceTitles<T extends Obj[] | undefined>(data: T): T {
  if (!Array.isArray(data)) return data
  let changed = false
  const out = data.map(tr => {
    if (!tr?.colorbar) return tr
    const cb = fixTitle(tr.colorbar)
    if (cb === tr.colorbar) return tr
    changed = true
    return { ...tr, colorbar: cb }
  })
  return (changed ? out : data) as T
}
