import { BDMedia } from 'app-bdmedia'
import { BDViewer } from 'app-bdviewer'
import type { View } from 'nitro-ui-renderer/hybrids'

export type Shown = { path: string; view?: View }

const media = new BDMedia()

export const viewer = {
  pictures: (items: (Shown & { url: string })[], headers: Record<string, string>, index: number) =>
    BDViewer.showPictures(items.map(({ path, url, view }) => ({ name: path.slice(path.lastIndexOf('/') + 1), url, source: view })), headers, index),
  video: (url: string, headers: Record<string, string>, name: string) => BDViewer.playVideo(url, headers, name),
  poster: (url: string, headers: Record<string, string>, maxEdge: number) => media.poster(url, headers, maxEdge),
  save: (url: string, headers: Record<string, string>, name: string, onProgress: (part: number) => void) => BDViewer.saveFile(url, headers, name, onProgress),
  close: () => BDViewer.close(),
}

export type Viewer = typeof viewer
