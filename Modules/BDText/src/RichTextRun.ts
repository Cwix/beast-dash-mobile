import type { RichTextIcon } from './RichTextIcon'

export interface RichTextRun {
  text: string
  bold?: boolean
  italic?: boolean
  strike?: boolean
  code?: boolean
  link?: string
  fill?: number
  icon?: RichTextIcon
}
