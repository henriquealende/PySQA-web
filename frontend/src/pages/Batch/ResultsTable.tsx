import clsx from 'clsx'
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import { useStore } from '../../store/useStore'
import { BATCH_STATS, type BatchRow, type BatchStat } from '../../types'
import NumberInput from '../../components/NumberInput'
import { useT } from '../../i18n'
import { passText } from './flow/labels'
import { cellVerdict, hasLimit, type Verdict } from '../../utils/batchLimits'
import type { Blocked, SetVerdict, TargetSet } from '../../utils/targetSets'
import { unitText } from './targets/words'
import { isModelKey } from '../../utils/batchModels'
import { ANNOYANCE_DOMAIN, isAnnoyanceColumn, isMetricColumn } from './config'
import { isJuryKey } from './jury'
import type { Column } from './useBatchTable'
import { AUDIO_EXT_RE } from '../../utils/audioFormats'

/** Three significant decimals for small values (sone, acum, asper), fewer for levels and speeds: 80.1 dB, 1200 rpm. */
/** Column width: flow columns carry a two-line name (analysis, then value), so they get more room. */
const colW = (key: string) => (key.startsWith('flow:') ? 160 : 120)
const cellNumber = (v: number): string => (Math.abs(v) >= 1000 ? v.toFixed(0) : Math.abs(v) >= 20 ? v.toFixed(1) : v.toFixed(3))

export interface SortState { key: string; dir: 'asc' | 'desc' }

/** The results: one row per file, one column per metric / annoyance model / own model, with limits, statistic choice, sorting and rank. */
export default function ResultsTable({ rows, columns, failedKeys, verdicts, sort, onSort, ranks, statOf, judged, targets, flowVerdict, inDbfs }: {
  rows: BatchRow[]; columns: Column[]; failedKeys: string[]; verdicts: Verdict[]
  judged: (r: BatchRow) => { row: BatchRow; blocked: Record<string, Blocked> }     // what each value may be compared with (#402)
  targets: TargetSet | null
  inDbfs: (k: string) => boolean                        // a limit typed under this column is read in dBFS
  flowVerdict: (r: BatchRow) => SetVerdict
  sort: SortState | null; onSort: (key: string) => void
  ranks: (number | null)[] | null                       // rank of each row in the sorted column (null: not sorted by a value column)
  statOf: (k: string) => BatchStat
}) {
  const t = useT()
  const { batchLimits: limits, setBatchLimit, setBatchStat } = useStore()
  const limited = columns.filter(c => limits[c.key] && (limits[c.key].min != null || limits[c.key].max != null))
  const showRank = !!ranks
  const judging = limited.length > 0 || !!targets
  const targetOf = (k: string) => targets?.limits.find(l => l.metric === k)
  const verdictText = (v: Verdict) => v === 'pass' ? t('pp.batch.pass') : v === 'fail' ? t('pp.batch.fail') : v === 'unjudged' ? t('tg.notJudged') : v === 'missing' ? t('pp.batch.incomplete') : ''
  const verdictMark = (v: Verdict) => v === 'pass' ? '✓' : v === 'fail' ? '✗' : ''
  const sortIcon = (key: string) => sort?.key === key ? (sort.dir === 'desc' ? <ArrowDown size={11} /> : <ArrowUp size={11} />) : <ArrowUpDown size={11} className="opacity-40" />
  const sortLabel = (key: string, label: string) => sort?.key === key
    ? t(sort.dir === 'desc' ? 'batch.sort.descending' : 'batch.sort.ascending', { name: label })
    : t('batch.sort.by', { name: label })
  const rankW = showRank ? 44 : 0

  return (
    <div className="overflow-auto rounded-xl border border-border bg-surface max-h-[70vh] shrink-0" data-testid="batch-table">
      <table className="text-[12px] border-collapse" style={{ tableLayout: 'fixed', width: '100%', minWidth: `${rankW + 180 + columns.reduce((s, c) => s + colW(c.key) + 10, 0) + (judging ? 110 : 0)}px` }}>
        <colgroup>
          {showRank && <col style={{ width: `${rankW}px` }} />}
          <col style={{ width: '180px' }} />
          {columns.map(c => <col key={c.key} style={{ width: `${colW(c.key)}px` }} />)}
          {judging && <col style={{ width: '110px' }} />}
        </colgroup>
        <thead className="text-[11px]">
          <tr className="bg-panel sticky top-0 z-10">
            {showRank && <th className="text-right px-2 py-2.5 text-muted font-semibold border-b border-border align-top" title={t('batch.rankTitle')}>#</th>}
            <th className="text-left px-3 py-2.5 text-muted font-semibold border-b border-border align-top">
              <button onClick={() => onSort('name')} aria-label={sortLabel('name', t('pp.batch.colFile'))} title={sortLabel('name', t('pp.batch.colFile'))}
                className="inline-flex items-center gap-1 hover:text-fg">{t('pp.batch.colFile')} {sortIcon('name')}</button>
            </th>
            {columns.map(c => (
              <th key={c.key} title={ANNOYANCE_DOMAIN.includes(c.key.replace('annoyance_', '')) ? t('pp.batch.domain.' + c.key.replace('annoyance_', '')) : undefined} className={clsx(
                'text-right px-3 py-2.5 font-semibold border-b border-l border-border whitespace-nowrap align-top',
                isJuryKey(c.key) ? 'text-orange/90' : isAnnoyanceColumn(c.key) || isModelKey(c.key) ? 'text-amber-400/80' : failedKeys.includes(c.key) ? 'text-muted/70' : 'text-muted'
              )}>
                <button onClick={() => onSort(c.key)} aria-label={sortLabel(c.key, c.label)} title={sortLabel(c.key, c.label)}
                  className="inline-flex items-center gap-1 hover:text-fg max-w-full">
                  {c.key.startsWith('flow:') ? (
                    <span className="flex flex-col items-end w-[124px] leading-tight">
                      <span className="truncate max-w-full font-normal">{c.label.slice(0, c.label.lastIndexOf(' · '))}</span>
                      <span className="truncate max-w-full">{c.label.slice(c.label.lastIndexOf(' · ') + 3)}</span>
                    </span>
                  ) : <span className="truncate">{c.label.split(' · ')[0]}</span>}{sortIcon(c.key)}
                </button>
                {isMetricColumn(c.key) && rows.some(r => r.raw?.[c.key]?.n5 != null) && (
                  <select aria-label={t('pp.batch.stat.label')} title={t('pp.batch.stat.title')} value={statOf(c.key)}
                    onChange={e => setBatchStat(c.key, e.target.value as BatchStat)}
                    className="block ml-auto mt-1 bg-field border border-border rounded px-1 py-0.5 text-[11px] text-fg font-normal">
                    {BATCH_STATS.map(s => <option key={s} value={s}>{t('pp.batch.stat.' + s)}</option>)}
                  </select>
                )}
                <span className="flex justify-end gap-1 mt-1">
                  <NumberInput value={limits[c.key]?.min ?? null} onChange={v => setBatchLimit(c.key, { min: v })}
                    placeholder={t('pp.batch.limitMin')} title={t('pp.batch.limitMinTitle')} />
                  <NumberInput value={limits[c.key]?.max ?? null} onChange={v => setBatchLimit(c.key, { max: v })}
                    placeholder={t('pp.batch.limitMax')} title={t('pp.batch.limitMaxTitle')} />
                </span>
                {inDbfs(c.key) && <span className="block mt-1 font-normal text-[11px] text-amber-400" data-testid="limit-dbfs">{t('batch.limit.dbfs')}</span>}
              </th>
            ))}
            {judging && <th title={targets ? t('tg.resultOfSet') : undefined} className="text-left px-3 py-2.5 text-muted font-semibold border-b border-l border-border align-top whitespace-nowrap">{t('pp.batch.colResult')}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const g = judged(row)
            return (
            <tr key={row.audio_id} className={clsx(i % 2 === 0 ? 'bg-surface' : 'bg-dark', 'hover:bg-teal/5 transition-colors')}>
              {showRank && <td className="px-2 py-2 text-right text-muted tabular-nums border-b border-border/50">{ranks![i] ?? '—'}</td>}
              <td className="px-3 py-2 text-fg border-b border-border/50" title={row.name} style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {row.name.replace(AUDIO_EXT_RE, '')}
                {row.channel && <span className="ml-1 rounded border border-border px-1 text-[11px] text-muted" data-testid="row-channel">{t('pp.ch.chip', { name: row.channel })}</span>}
                {row.uncalibrated && <span className="ml-1 text-amber-400" title={t('pp.batch.uncalibratedTip')} aria-label={t('pp.batch.notCalibrated')}>*</span>}
                {row.section && <span className="block text-[11px] text-teal/80">{t('pp.batch.section', { a: row.section[0], b: row.section[1] })}</span>}
              </td>
              {columns.map(c => {
                const why = hasLimit(limits[c.key]) ? g.blocked[c.key] : undefined
                const v = cellVerdict(g.row[c.key], limits[c.key], why)
                const whyText = why ? t('tg.blocked.' + why, { unit: unitText(c.key, targetOf(c.key)?.unit ?? ''), stat: t('pp.batch.stat.' + (targetOf(c.key)?.stat ?? 'global')) }) : undefined
                return (
                  <td key={c.key} title={whyText} data-blocked={why} className={clsx(
                    'px-3 py-2 text-right font-mono tabular-nums border-b border-l border-border/50',
                    v === 'fail' ? 'bg-red-500/15 text-red-300' : v === 'pass' ? 'bg-teal/10' : '',
                    v !== 'fail' && (isJuryKey(c.key) ? 'text-orange' : isAnnoyanceColumn(c.key) || isModelKey(c.key) ? 'text-amber-400' : 'text-teal')
                  )}>
                    {v === 'pass' && <span className="mr-1 text-teal" aria-label={t('pp.batch.pass')}>✓</span>}
                    {v === 'fail' && <span className="mr-1" aria-label={t('pp.batch.fail')}>✗</span>}
                    {why && row[c.key] != null && <span className="mr-1 text-amber-400" aria-label={whyText}>?</span>}
                    {row[c.key] != null ? (/^flow:.+:pass$/.test(c.key) ? passText(t, Number(row[c.key])) : cellNumber(Number(row[c.key]))) : <span className="text-muted/70">—</span>}
                  </td>
                )
              })}
              {judging && (
                <td title={targets?.flow.length ? t('tg.flowPart', { v: verdictText(flowVerdict(row)) || '—' }) : undefined} className={clsx('px-3 py-2 border-b border-l border-border/50 font-semibold whitespace-nowrap',
                  verdicts[i] === 'pass' ? 'text-teal' : verdicts[i] === 'fail' ? 'text-red-300' : 'text-muted')}>
                  {verdictMark(verdicts[i])} {verdictText(verdicts[i]) || '—'}
                  {verdicts[i] === 'unjudged' && Object.entries(g.blocked).some(([k, why]) => why === 'uncal' && hasLimit(limits[k])) && (
                    <span className="block font-normal text-[11px] text-amber-400" data-testid="why-uncal">{t('tg.why.uncal')}</span>
                  )}
                </td>
              )}
            </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
