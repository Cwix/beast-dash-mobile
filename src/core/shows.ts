import type { Api } from './api'
import type { Ports } from './contract'
import SHARED_CHAT from './shared-chat.cjs'

const PAGES = 24

export class MissingShow extends Error {}

export const { fitShow, showHeight } = SHARED_CHAT

export function showLoader(ports: Pick<Ports, 'http'>, api: () => Pick<Api, 'showUrl' | 'headers'>): (id: string) => Promise<string> {
  const pages = new Map<string, Promise<string>>()
  const load = async (id: string) => {
    const { showUrl, headers } = api()
    const response = await ports.http({ method: 'GET', url: showUrl(id), headers: headers() })
    if (response.status === 404) throw new MissingShow(id)
    if (response.status !== 200) throw new Error(`Chart failed (HTTP ${response.status})`)
    return response.text()
  }
  return (id) => {
    const known = pages.get(id)
    if (known) return known
    const page = load(id)
    pages.set(id, page)
    page.catch(() => pages.delete(id))
    if (pages.size > PAGES) pages.delete(pages.keys().next().value!)
    return page
  }
}
