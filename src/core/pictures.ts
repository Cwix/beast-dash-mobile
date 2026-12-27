import type { Api } from './api'
import type { Connection, Ports } from './contract'

export class MissingPicture extends Error {}

const homeOf = (connection: Connection): Promise<string> =>
  new Promise((resolve) => {
    const known = connection.state()?.host.home
    if (known) return resolve(known)
    const stop = connection.subscribe(() => {
      const home = connection.state()?.host.home
      if (!home) return
      stop()
      resolve(home)
    })
  })

export const pictureLoader = (ports: Ports, api: Api, connection: Connection) => async (path: string): Promise<ArrayBuffer> => {
  const full = path.startsWith('~/') ? (await homeOf(connection)) + path.slice(1) : path
  const response = await ports.http({ method: 'GET', url: api.imageUrl(full), headers: api.headers() })
  if (response.status === 404) throw new MissingPicture(`No image at ${full}`)
  if (response.status !== 200) throw new Error(`Image failed (HTTP ${response.status})`)
  const chunks: Uint8Array[] = []
  for await (const chunk of response.stream()) chunks.push(chunk)
  const bytes = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0))
  chunks.reduce((offset, chunk) => {
    bytes.set(chunk, offset)
    return offset + chunk.length
  }, 0)
  return bytes.buffer
}
