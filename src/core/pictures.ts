import type { Api } from './api'
import type { Connection, HttpResponse, Ports } from './contract'
import SHARED_CHAT from './shared-chat.cjs'

export class MissingPicture extends Error {}

export type PictureSize = { width: number; height: number }

const PICTURE = /\.(png|jpe?g|gif|webp)$/i
const VIDEO = /\.(mp4|mov|m4v|webm|mkv)$/i

export const isPicture = (path: string): boolean => PICTURE.test(path)

export const isVideo = (path: string): boolean => VIDEO.test(path)

export const pictureTile = SHARED_CHAT.pictureTile

export const pictureGrid = SHARED_CHAT.pictureGrid

export const captionOf = ({ src, alt }: { src: string; alt: string }): string | undefined =>
  alt && alt !== src.slice(src.lastIndexOf('/') + 1).replace(/[[\]\\]+/g, ' ') ? alt : undefined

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

export const fullPath = async (connection: Connection, path: string): Promise<string> =>
  path.startsWith('~/') ? (await homeOf(connection)) + path.slice(1) : path

export const pictureUrl = async (api: Pick<Api, 'imageUrl'>, connection: Connection, path: string): Promise<string> =>
  api.imageUrl(await fullPath(connection, path))

export async function fileSource(api: Pick<Api, 'locate' | 'fileUrl' | 'headers'>, connection: Connection, path: string) {
  const found = await api.locate(await fullPath(connection, path))
  if (found.ok) return { url: api.fileUrl(found.data.id, found.data.rel), headers: api.headers(), name: found.data.name }
  throw found.status === 404 ? new MissingPicture(found.error) : new Error(found.error)
}

export async function bytesOf(response: HttpResponse): Promise<ArrayBuffer> {
  const chunks: Uint8Array[] = []
  for await (const chunk of response.stream()) chunks.push(chunk)
  const bytes = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0))
  chunks.reduce((offset, chunk) => {
    bytes.set(chunk, offset)
    return offset + chunk.length
  }, 0)
  return bytes.buffer
}

export const pictureLoader = (ports: Ports, api: Api, connection: Connection) => async (path: string): Promise<ArrayBuffer> => {
  const url = await pictureUrl(api, connection, path)
  const response = await ports.http({ method: 'GET', url, headers: api.headers() })
  if (response.status === 404) throw new MissingPicture(`No image at ${path}`)
  if (response.status !== 200) throw new Error(`Image failed (HTTP ${response.status})`)
  return bytesOf(response)
}

const isTurned = (view: DataView, tiff: number, end: number): boolean => {
  const little = view.getUint16(tiff) === 0x4949
  const entries = tiff + view.getUint32(tiff + 4, little)
  const count = view.getUint16(entries, little)
  for (let at = entries + 2; at < entries + 2 + count * 12 && at + 12 <= end; at += 12) {
    if (view.getUint16(at, little) === 0x0112) return view.getUint16(at + 8, little) >= 5
  }
  return false
}

function jpegSize(view: DataView): PictureSize | null {
  let turned = false
  let at = 2
  while (at + 9 < view.byteLength) {
    if (view.getUint8(at) !== 0xff) return null
    const marker = view.getUint8(at + 1)
    if (marker === 0xff) {
      at += 1
      continue
    }
    const length = view.getUint16(at + 2)
    if (marker === 0xe1 && view.getUint32(at + 4) === 0x45786966) turned = isTurned(view, at + 10, at + 2 + length)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = view.getUint16(at + 5)
      const width = view.getUint16(at + 7)
      return turned ? { width: height, height: width } : { width, height }
    }
    at += 2 + length
  }
  return null
}

function webpSize(view: DataView): PictureSize | null {
  const kind = view.getUint32(12)
  if (kind === 0x56503858) {
    const edge = (at: number) => 1 + view.getUint16(at, true) + (view.getUint8(at + 2) << 16)
    return { width: edge(24), height: edge(27) }
  }
  if (kind === 0x5650384c) {
    const bits = view.getUint32(21, true)
    return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) }
  }
  return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff }
}

function readSize(view: DataView): PictureSize | null {
  const head = view.getUint32(0)
  if (head === 0x89504e47) return { width: view.getUint32(16), height: view.getUint32(20) }
  if (head === 0x47494638) return { width: view.getUint16(6, true), height: view.getUint16(8, true) }
  if (head === 0x52494646) return webpSize(view)
  return head >>> 16 === 0xffd8 ? jpegSize(view) : null
}

export function pictureSize(bytes: ArrayBuffer): PictureSize | null {
  try {
    const size = readSize(new DataView(bytes))
    return size && size.width > 0 && size.height > 0 ? size : null
  } catch {
    return null
  }
}
