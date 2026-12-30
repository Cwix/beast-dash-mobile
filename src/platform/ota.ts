import { CallstackOTADriver, OTA } from 'nitro-ota'
import { Platform } from 'nitro-ui-core'
import type { Server } from '../core/contract'
import { HOST, PROJECT, UPDATE_KEYS, type Installed } from '../core/updates'

const platform = Platform.OS === 'ios' ? 'ios' : 'android'

let server: Pick<Server, 'url' | 'token'> | null = null

const fromServer = ((input, init) => {
  const url = String(input)
  if (!server || !url.startsWith(HOST)) throw new Error('An update comes only from the paired server')
  return fetch(`${server.url.replace(/\/+$/, '')}/api/app-update/${url.slice(HOST.length)}`, {
    ...init,
    headers: { ...(init?.headers as Record<string, string> | undefined), authorization: `Bearer ${server.token}` },
    credentials: 'omit',
  })
}) as typeof fetch

OTA.configure({
  driver: new CallstackOTADriver({ projectId: PROJECT, catalogBaseUrl: HOST, publicKeys: UPDATE_KEYS, fetchImpl: fromServer }),
  platform,
  fetchImpl: fromServer,
})

export const confirmStarted = () => void OTA.confirmReady()

export const restart = () => OTA.reload()

async function take(from: Pick<Server, 'url' | 'token'>) {
  server = from
  const plan = await OTA.checkForUpdate()
  await OTA.downloadAndStage(plan)
}

export function installed(): Installed | null {
  const state = OTA.getState()
  return state ? { platform, fingerprint: state.fingerprint, staged: state.stagedReleaseId, failed: state.failedReleaseIds, take } : null
}
