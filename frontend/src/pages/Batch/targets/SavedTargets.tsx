/** The target sets of the account on *My account* (#402): rename, delete, take one out as a file and bring a file in. */
import { useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import SavedList from '../../../components/account/SavedList'
import { useItemAction } from '../../../components/account/useItemAction'
import { createItem, getItem, listItems } from '../../../api/itemsApi'
import { toast } from '../../../store/useToast'
import { useT } from '../../../i18n'
import { freeName, type ItemSummary } from '../../../utils/accountItems'
import { fileErrorKey, MAX_SET_NAME, targetsPayload } from '../../../utils/targetSets'
import { downloadSet, readSetFile, setFromItem } from './TargetsDialog'

export default function SavedTargets() {
  const t = useT()
  const { busy, run } = useItemAction()
  const [reload, setReload] = useState(0)
  const file = useRef<HTMLInputElement>(null)

  const download = (item: ItemSummary) => void run(async () => {
    const set = setFromItem((await getItem(item.id)).payload, item.name)
    if (set) downloadSet(set)
    else toast.error(t('tg.err.unreadable'))
  })
  const add = async (f: File | undefined) => {
    if (file.current) file.current.value = ''
    if (!f) return
    let set
    try { set = await readSetFile(f) } catch (e) { toast.error(t(fileErrorKey(e))); return }
    void run(async () => {
      // a set with the same name stays: the new one comes in beside it
      const name = freeName(set.name, new Set((await listItems('targets')).map(i => i.name)), MAX_SET_NAME)
      await createItem('targets', name, targetsPayload({ ...set, name }))
      setReload(n => n + 1); toast.success(t('acc.items.saved'))
    })
  }
  return (
    <div className="flex flex-col gap-1">
      <h4 className="eyebrow">{t('acc.saved.targets')}</h4>
      <SavedList kind="targets" onOpen={download} openLabel={t('acc.saved.exportTargets')} reload={reload} />
      <button type="button" className="btn btn-secondary btn-sm self-start" disabled={busy} onClick={() => file.current?.click()} data-testid="account-targets-import">
        <Upload size={13} aria-hidden="true" />{t('acc.saved.importTargets')}
      </button>
      <input ref={file} type="file" accept=".pysqa-metas,.json,application/json" className="hidden" data-testid="account-targets-file" onChange={e => void add(e.target.files?.[0])} />
    </div>
  )
}
