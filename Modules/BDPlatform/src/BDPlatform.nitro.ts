import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/BDPlatform'

@iOS({ language: 'swift', implementation: { className: 'HybridBDPlatform' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridBDPlatform' } })
export declare class BDPlatform extends HybridObject {
  public constructor()

  readSecret(key: string): Promise<string | undefined>
  writeSecret(key: string, value: string | undefined): Promise<void>

  copyText(text: string): void
  randomId(): string
}
