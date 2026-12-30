import { Android, iOS, type HybridObject } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'

export * from '#nitro/BDViewer'

export interface ViewerPicture {
  name: string
  url: string
  link?: string
  caption?: string
  source?: View
}

@iOS({ language: 'swift', implementation: { className: 'HybridBDViewer' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridBDViewer' } })
export declare class BDViewer extends HybridObject {
  static showPictures(pictures: ViewerPicture[], headers: Record<string, string>, index: number): void
  static playVideo(url: string, headers: Record<string, string>, name: string): void
  static saveFile(url: string, headers: Record<string, string>, name: string, onProgress: (part: number) => void): Promise<boolean>
  static copyPicture(url: string, headers: Record<string, string>, name: string): Promise<void>
  static sharePicture(url: string, headers: Record<string, string>, name: string): Promise<void>
  static shareText(text: string): void
  static close(): void
}
