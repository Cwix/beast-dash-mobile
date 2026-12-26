import { Android, iOS, type HybridObject } from 'nitro-core'
import type { ListenerSubscription } from './ListenerSubscription'

export * from '#nitro/BDPush'

export type PushState = 'on' | 'off' | 'denied' | 'unavailable' | 'failed'

export interface PushStatus {
  state: PushState
  message: string
}

@iOS({ language: 'swift', implementation: { className: 'HybridBDPush' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridBDPush' } })
export declare class BDPush extends HybridObject {
  public constructor()

  registerPhone(ask: boolean): Promise<PushStatus>
  unregisterPhone(): Promise<PushStatus>

  takeOpened(): string | undefined
  addOnOpenedListener(listener: () => void): ListenerSubscription

  setActiveChat(session: string | undefined): void
  clear(session: string): void
}
