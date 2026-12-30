import { CallstackOTADriver, OTA } from 'nitro-ota'
import { Platform } from 'nitro-ui-core'
import type { Server } from '../core/contract'
import { HOST, PROJECT, UPDATE_KEYS } from '../core/updates'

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
  platform: Platform.OS === 'ios' ? 'ios' : 'android',
  fetchImpl: fromServer,
})

export const confirmStarted = () => OTA.confirmReady()

export async function checkUpdate(from: Pick<Server, 'url' | 'token'>) {
  server = from
  const plan = await OTA.checkForUpdate()
  await OTA.downloadAndStage(plan)
}
