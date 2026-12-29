import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/BDMedia'

export interface PickedFile {
  uri: string
  name: string
  size: number
  mime: string
}

export interface UploadResult {
  status: number
  body: string
}

export interface VideoPoster {
  image: ArrayBuffer
  seconds: number
}

@iOS({ language: 'swift', implementation: { className: 'HybridBDMedia' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridBDMedia' } })
export declare class BDMedia extends HybridObject {
  public constructor()

  pickPhotos(): Promise<PickedFile[]>
  takePhoto(): Promise<PickedFile[]>
  pickFiles(): Promise<PickedFile[]>
  keepCopied(uri: string, name: string): Promise<PickedFile>
  scanCode(): Promise<string | undefined>

  upload(id: string, uri: string, url: string, headers: Record<string, string>, onProgress: (sent: number, total: number) => void): Promise<UploadResult>
  cancelUpload(id: string): void

  requestMicrophone(): Promise<boolean>
  startRecording(onInterrupted: () => void): Promise<void>
  stopRecording(): Promise<PickedFile | undefined>
  level(): number

  fileSize(uri: string): number
  discard(uri: string): void

  renderIcon(data: ArrayBuffer, svg: boolean, size: number): Promise<ArrayBuffer>
  poster(url: string, headers: Record<string, string>, maxEdge: number): Promise<VideoPoster>
}
