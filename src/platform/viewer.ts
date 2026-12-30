import { BDMedia } from 'app-bdmedia'
import { BDViewer } from 'app-bdviewer'
import type { View } from 'nitro-ui-renderer/hybrids'

export type Shown = { path: string; view?: View }

const media = new BDMedia()

export const viewer = {
  pictures: (items: (Shown & { url: string; link?: string; caption?: string })[], headers: Record<string, string>, index: number) =>
    BDViewer.showPictures(
      items.map(({ path, url, link, caption, view }) => ({ name: path.slice(path.lastIndexOf('/') + 1), url, link, caption, source: view })),
      headers,
      index,
    ),
  copyPicture: (url: string, headers: Record<string, string>, name: string) => BDViewer.copyPicture(url, headers, name),
  sharePicture: (url: string, headers: Record<string, string>, name: string) => BDViewer.sharePicture(url, headers, name),
  shareText: (text: string) => BDViewer.shareText(text),
  video: (url: string, headers: Record<string, string>, name: string) => BDViewer.playVideo(url, headers, name),
  poster: (url: string, headers: Record<string, string>, maxEdge: number) => media.poster(url, headers, maxEdge),
  save: (url: string, headers: Record<string, string>, name: string, onProgress: (part: number) => void) => BDViewer.saveFile(url, headers, name, onProgress),
  close: () => BDViewer.close(),
}

export type Viewer = typeof viewer
