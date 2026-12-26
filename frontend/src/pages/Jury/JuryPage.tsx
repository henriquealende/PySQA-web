import { useCallback, useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { FilePlus2, FolderOpen, Save, ShieldCheck, Trash2 } from 'lucide-react'
import { useT, useLang } from '../../i18n'
import { toast } from '../../store/useToast'
import { useAuralStore } from '../../store/useAuralStore'
import { getVersionInfo } from '../../api/provenance'
import { DEFAULT_ADJECTIVES_EN, DEFAULT_ADJECTIVES_PT, JURY_EXT, JURY_FORMAT, JURY_FORMAT_VERSION, newId, validateTest, type JurySession, type JuryTest } from './model'
import { deleteTest, listSessions, listTests, loadTest, requestPersistence, saveTest } from './storage'
import { downloadTestFile } from './exportJury'
import EmptyState from '../../components/ui/EmptyState'
import InfoTip from '../../components/ui/InfoTip'
import Builder from './Builder'
import Apply from './Apply'
import Results from './Results'

type Tab = 'build' | 'apply' | 'results'
type TestListItem = Awaited<ReturnType<typeof listTests>>[number]

const LAST_KEY = 'pysqa-jury-last'

/** A new, empty test in the interface language (texts the researcher can edit). */
export function blankTest(t: (k: string) => string, lang: 'pt' | 'en'): JuryTest {
  const level = useAuralStore.getState().level
  return {
    format: JURY_FORMAT, formatVersion: JURY_FORMAT_VERSION, id: newId('test'), title: t('jury.newTitle'),
    created: new Date().toISOString(), appVersion: null, method: 'paired', question: t('jury.q.annoying'),
    scaleEnds: [t('jury.scale.low'), t('jury.scale.high')], adjectives: lang === 'pt' ? DEFAULT_ADJECTIVES_PT : DEFAULT_ADJECTIVES_EN,
    bothOrders: false, presentations: 1, training: 2, familiarize: true, pauseEvery: 20, consent: t('jury.consentDefault'),
    askAge: true, askHearing: true, headphoneCheck: true,
    fsDbSpl: level.mode !== 'off' ? level.fs_db_spl : null, headphone: '', researcherPin: '', stimuli: [],
  }
}

/**
 * The listening test page (issue #26): the researcher builds a test from the stimuli prepared in the app, applies it to
 * one listener at a time on this computer and reads the analysis. The test and the answers stay in this browser.
 */
export default function JuryPage() {
  const t = useT()
  const lang = useLang((s) => s.lang)
  const [tab, setTab] = useState<Tab>('build')
  const [tests, setTests] = useState<TestListItem[]>([])
  const [test, setTest] = useState<JuryTest | null>(null)
  const [sessions, setSessions] = useState<JurySession[]>([])
  const saveTimer = useRef<number | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const refreshList = useCallback(async () => setTests(await listTests()), [])
  const refreshSessions = useCallback(async (id: string) => setSessions(await listSessions(id)), [])

  const open = useCallback(async (id: string): Promise<boolean> => {
    let x: JuryTest | null = null
    try { x = await loadTest(id) } catch { /* unreadable: treated as broken below */ }
    // a test saved by an older page or written by hand is checked again: a broken one is named, never rendered
    const checked = x ? validateTest(x, { draft: true }) : null   // a new test has no sound yet
    if (!checked || 'errors' in checked) {
      try { if (localStorage.getItem(LAST_KEY) === id) localStorage.removeItem(LAST_KEY) } catch { /* nothing */ }
      toast.error(t('jury.err.broken', { list: checked && 'errors' in checked ? checked.errors.join(', ') : '—' }))
      return false
    }
    x = checked.test
    setTest(x)
    await refreshSessions(id)
    try { localStorage.setItem(LAST_KEY, id) } catch { /* not remembered */ }
    return true
  }, [refreshSessions, t])

  useEffect(() => {
    void (async () => {
      const list = await listTests()
      setTests(list)
      let last: string | null = null
      try { last = localStorage.getItem(LAST_KEY) } catch { /* none */ }
      // the last test first, then the others: one broken test never hides the rest
      const order = [...list.filter((x) => x.id === last), ...list.filter((x) => x.id !== last)]
      for (const x of order) if (await open(x.id)) break
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Edits are saved a moment after they stop (the stimuli make the test large)
  const update = useCallback((patch: Partial<JuryTest> | ((cur: JuryTest) => Partial<JuryTest> | null)) => {
    setTest((cur) => {
      if (!cur) return cur
      const p = typeof patch === 'function' ? patch(cur) : patch
      if (!p) return cur
      const next = { ...cur, ...p }
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
      saveTimer.current = window.setTimeout(() => { saveTest(next).then(refreshList, () => toast.error(t('jury.err.storage'))) }, 400)
      return next
    })
  }, [refreshList, t])

  const createNew = async () => {
    const x = blankTest(t, lang)
    const v = await getVersionInfo()
    x.appVersion = v?.version ?? null
    try { await saveTest(x) } catch { toast.error(t('jury.err.storage')); return }
    void requestPersistence()
    await refreshList()
    await open(x.id)
    setTab('build')
  }

  const duplicate = async () => {
    if (!test) return
    const x: JuryTest = { ...test, id: newId('test'), title: `${test.title} (${t('jury.copy')})`, created: new Date().toISOString() }
    try { await saveTest(x) } catch { toast.error(t('jury.err.storage')); return }
    await refreshList(); await open(x.id); setTab('build')
  }

  const importFile = async (f: File) => {
    try {
      const parsed = validateTest(JSON.parse(await f.text()))
      if ('errors' in parsed) { toast.error(t('jury.err.file', { list: parsed.errors.join(', ') })); return }
      const existing = await loadTest(parsed.test.id)
      const x = existing ? { ...parsed.test, id: newId('test') } : parsed.test   // the same test opened twice keeps both answer sets apart
      await saveTest(x)
      void requestPersistence()
      await refreshList(); await open(x.id); setTab('build')
      toast.success(t('jury.imported', { name: x.title }))
    } catch { toast.error(t('jury.err.file', { list: 'JSON' })) }
  }

  const remove = async () => {
    if (!test) return
    if (!window.confirm(t('jury.confirmDeleteTest', { name: test.title, n: sessions.length }))) return
    await deleteTest(test.id)
    setTest(null); setSessions([])
    const list = await listTests(); setTests(list)
    if (list[0]) await open(list[0].id)
  }

  const locked = sessions.length > 0
  const tabs: { id: Tab; label: string }[] = [
    { id: 'build', label: t('jury.tab.build') },
    { id: 'apply', label: t('jury.tab.apply') },
    { id: 'results', label: `${t('jury.tab.results')}${sessions.length ? ` (${sessions.length})` : ''}` },
  ]

  return (
    <div className="flex-1 overflow-y-auto text-fg" data-testid="jury-page">
      <div className="max-w-5xl mx-auto px-4 py-5 flex flex-col gap-4">
        <h1 className="sr-only">{t('jury.title')}</h1>
        {!tests.length && !test ? (
          <div className="flex justify-center pt-6 sm:pt-16">
            <EmptyState testId="jury-empty" title={t('jury.emptyState.title')}
              steps={[t('jury.emptyState.s1'), t('jury.emptyState.s2'), t('jury.emptyState.s3')]}
              actions={<>
                <button onClick={() => void createNew()} className="btn btn-primary"><FilePlus2 size={14} aria-hidden="true" />{t('jury.new')}</button>
                <button onClick={() => fileInput.current?.click()} className="btn btn-secondary"><FolderOpen size={14} aria-hidden="true" />{t('jury.openFile')}</button>
              </>}
              note={<span className="flex items-start gap-1.5"><ShieldCheck size={14} className="text-teal shrink-0" aria-hidden="true" />{t('jury.privacy')}</span>} />
          </div>
        ) : (
        <p className="text-xs text-muted flex items-start gap-1.5"><ShieldCheck size={14} className="text-teal shrink-0 mt-0.5" aria-hidden="true" />{t('jury.privacy')}<InfoTip label={t('jury.title')} testId="jury-intro">{t('jury.intro')}</InfoTip></p>
        )}

        <div className={clsx('flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2', !tests.length && !test && 'hidden')}>
          <label className="text-xs text-muted" htmlFor="jury-test">{t('jury.test')}</label>
          <select id="jury-test" value={test?.id ?? ''} onChange={(e) => void open(e.target.value)} disabled={!tests.length}
            className="bg-dark border border-field rounded px-2 py-1 text-sm min-w-[14rem]">
            {!tests.length && <option value="">{t('jury.noTests')}</option>}
            {tests.map((x) => <option key={x.id} value={x.id}>{x.title} · {t(`jury.method.${x.method}`)} · {x.stimuli} {t('jury.sounds')}</option>)}
          </select>
          <button onClick={() => void createNew()} className="btn btn-sm btn-secondary"><FilePlus2 size={14} aria-hidden="true" />{t('jury.new')}</button>
          <button onClick={() => fileInput.current?.click()} className="btn btn-sm btn-secondary"><FolderOpen size={14} aria-hidden="true" />{t('jury.openFile')}</button>
          <input ref={fileInput} type="file" accept={`${JURY_EXT},application/json`} className="hidden" data-testid="jury-open-input"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importFile(f) }} />
          {test && <button onClick={() => downloadTestFile(test)} disabled={!test.stimuli.length} className="btn btn-sm btn-secondary"><Save size={14} aria-hidden="true" />{t('jury.saveFile')}</button>}
          {test && <button onClick={() => void remove()} className="btn btn-sm btn-ghost ml-auto hover:text-orange" aria-label={t('jury.deleteTest')} title={t('jury.deleteTest')}><Trash2 size={14} aria-hidden="true" /></button>}
        </div>

        {!test ? (
          tests.length > 0 && <p className="text-sm text-muted text-center py-8">{t('jury.pick')}</p>
        ) : (
          <>
            <nav className="flex gap-1 border-b border-border" role="tablist">
              {tabs.map((x) => (
                <button key={x.id} role="tab" aria-selected={tab === x.id} onClick={() => setTab(x.id)} data-testid={`jury-tab-${x.id}`}
                  className={clsx('px-4 py-2 text-sm -mb-px border-b-2', tab === x.id ? 'border-teal text-fg' : 'border-transparent text-muted hover:text-fg')}>
                  {x.label}
                </button>
              ))}
            </nav>
            {tab === 'build' && <Builder test={test} update={update} locked={locked} onDuplicate={() => void duplicate()} />}
            {tab === 'apply' && <Apply test={test} sessions={sessions} refresh={() => refreshSessions(test.id)} onShowResults={() => setTab('results')} />}
            {tab === 'results' && <Results test={test} sessions={sessions} refresh={() => refreshSessions(test.id)} />}
          </>
        )}
      </div>
    </div>
  )
}
