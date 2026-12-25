import { Asset, deleteAsset, EnvParams, NO_ENV, SynthParams, synthesizeRoom } from '../../api/auralizationApi'
import { useAuralStore } from '../../store/useAuralStore'

/** The environment as it is rendered: none without a file, and the synthetic room in use with its parameters. */
export function envInUse(env: EnvParams, synthAssetId: string | null, synthUsed: SynthParams | null, assets: Asset[]): EnvParams {
  if (env.type !== 'none' && !env.asset) return NO_ENV
  if (env.type !== 'rir' || !synthUsed || env.asset !== synthAssetId) return env
  return { ...env, synth: { ...synthUsed, name: assets.find((a) => a.asset_id === env.asset)?.name ?? '' } }
}

/**
 * Make a synthetic room on the server and select it as the environment. The synthetic room made before is removed
 * first, so trying scene after scene does not fill the 4-file limit of room responses.
 */
export async function applySyntheticRoom(sessionId: string, fs: number, name: string, params: SynthParams): Promise<Asset> {
  const previous = useAuralStore.getState().synthAssetId
  if (previous) await deleteAsset(sessionId, previous)
  const asset = await synthesizeRoom(sessionId, name, fs, params)
  const s = useAuralStore.getState()
  s.setAssets([...s.assets.filter((a) => a.asset_id !== previous), asset])
  s.setSynthAsset(asset.asset_id, { ...params, rt60: { ...params.rt60 } })
  s.setEnv({ type: 'rir', asset: asset.asset_id })
  return asset
}
