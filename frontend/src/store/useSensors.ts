/**
 * The sensor library of the signed-in person (#401): one saved item of the account (`kind: 'sensors'`), read when a screen
 * first needs it. Signed out there is nothing here. A change is made on a fresh copy of the item, so a sensor added or
 * edited elsewhere is not written over.
 */
import { create } from 'zustand'
import { createItem, getItem, ItemError, listItems, updateItem } from '../api/itemsApi'
import { SignedOutError } from '../api/accountApi'
import { messageOf } from '../api/errors'
import { useAccount } from './useAccount'
import { PREFERENCES_NAME } from '../utils/accountItems'
import { readSensors, sensorsPayload, type Sensor } from '../utils/sensors'
import { t } from '../i18n'

interface State {
  sensors: Sensor[]
  status: 'idle' | 'loading' | 'ready' | 'error'
  error: string
  load: () => Promise<void>
  /** Applies `change` to the list as it is in the account now and keeps the result. Throws what the server says. */
  change: (change: (list: Sensor[]) => Sensor[]) => Promise<void>
}

async function fetchItem(): Promise<{ id: string; revision: number; sensors: Sensor[] } | null> {
  const found = (await listItems('sensors'))[0]
  if (!found) return null
  const full = await getItem(found.id)
  const sensors = readSensors(full.payload)
  if (!sensors) throw new Error(t('sens.unreadable'))      // a newer format: never write over it
  return { id: full.id, revision: full.revision, sensors }
}

let generation = 0          // goes up when the person changes: an answer of the one before is thrown away

export const useSensors = create<State>((set, get) => ({
  sensors: [], status: 'idle', error: '',
  load: async () => {
    if (get().status === 'loading' || !useAccount.getState().me) return
    const mine = generation
    set({ status: 'loading', error: '' })
    try {
      const item = await fetchItem()
      if (mine === generation) set({ sensors: item?.sensors ?? [], status: 'ready' })
    } catch (e) {
      if (e instanceof SignedOutError) useAccount.getState().setMe(null)
      if (mine === generation) set({ status: 'error', error: messageOf(e) })
    }
  },
  change: async (change) => {
    const mine = generation
    for (let attempt = 0; ; attempt++) {
      const item = await fetchItem()
      const next = change(item?.sensors ?? [])
      try {
        if (item) await updateItem(item.id, item.revision, { payload: sensorsPayload(next) })
        else await createItem('sensors', PREFERENCES_NAME, sensorsPayload(next))
      } catch (e) {
        // changed elsewhere between the reading and the writing: read again, once
        if (attempt === 0 && e instanceof ItemError && (e.code === 'item_conflict' || e.code === 'item_exists')) continue
        throw e
      }
      if (mine === generation) set({ sensors: next, status: 'ready', error: '' })
      return
    }
  },
}))

// another person (or nobody) signed in: nothing of the one before stays on screen
useAccount.subscribe((s, before) => {
  if (s.me?.created_at !== before.me?.created_at) {
    generation++
    useSensors.setState({ sensors: [], status: 'idle', error: '' })
  }
})
