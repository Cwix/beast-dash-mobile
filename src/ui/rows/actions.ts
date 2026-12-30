import type { ReactNode } from 'react'
import { Linking } from 'nitro-links'
import type { AskRow, OutboxItem, QueuedMessage, ToolDetail } from '../../core/contract'
import { isWebLink } from '../../core/markdown'

export type RowActions = {
  copy(text: string): void
  loadImage(path: string): Promise<ArrayBuffer>
  pictures?(): { path: string; caption?: string }[]
  toolDetail(id: string): Promise<ToolDetail>
  sendQueued(id: string): void
  dequeue(id: string): void
  editQueued(item: QueuedMessage): void
  sendAgain(item: OutboxItem): void
  discard(item: OutboxItem): void
  stopTask(id: string): void
  renderAsk(data: AskRow): ReactNode
}

export const openLink = (url: string): void => {
  if (isWebLink(url)) Linking.openURL(url).catch(() => {})
}

export const openStore = (url: string): void => {
  Linking.openURL(url).catch(() => {})
}

export const openPhoneSettings = (): void => {
  Linking.openSettings().catch(() => {})
}
