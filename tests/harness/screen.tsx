import { Component, createRef, type ReactNode } from 'react'
import { expect, waitFor } from 'nitro-ui-harness'
import type { ViewRef } from 'nitro-ui-renderer'

type Fiber = {
  type: unknown
  memoizedProps: Record<string, any> | null
  child: Fiber | null
  sibling: Fiber | null
  return: Fiber | null
  stateNode: { current: Fiber }
}

export class Tree extends Component<{ children: ReactNode }> {
  render() {
    return this.props.children
  }
}

const every = (from: Fiber): Fiber[] => {
  const found: Fiber[] = []
  const next = [from]
  while (next.length) {
    const fiber = next.pop()!
    found.push(fiber)
    if (fiber !== from && fiber.sibling) next.push(fiber.sibling)
    if (fiber.child) next.push(fiber.child)
  }
  return found
}

export const createScreen = () => {
  const ref = createRef<Tree>()
  const all = () => {
    let top = (ref.current as unknown as { _reactInternals: Fiber })._reactInternals
    while (top.return) top = top.return
    return every(top.stateNode.current)
  }
  const button = (label: string) =>
    all().findLast((fiber) => fiber.memoizedProps?.role === 'button' && String(fiber.memoizedProps.label).startsWith(label))
  const text = () =>
    all()
      .flatMap(({ type, memoizedProps }) => {
        if (typeof type !== 'string') return []
        if (Array.isArray(memoizedProps?.runs)) return [memoizedProps.runs.map((run: { text: string }) => run.text).join('')]
        return [[memoizedProps?.children].flat().filter((part) => typeof part === 'string').join('')]
      })
      .join('\n')
  return {
    ref,
    text,
    has: (label: string) => button(label) !== undefined,
    props: (component: unknown) => all().filter((fiber) => fiber.type === component).map((fiber) => fiber.memoizedProps!),
    labels: () => all().filter((fiber) => fiber.type === 'Text').map((fiber) => fiber.stateNode as unknown as ViewRef),
    async tap(label: string, timeout = 5000) {
      const found = await waitFor(() => {
        const one = button(label)
        expect(one !== undefined && !one.memoizedProps!.disabled).toBe(true)
        return one!
      }, { timeout })
      for (const fiber of every(found)) for (const one of fiber.memoizedProps?.gestureRecognizers ?? []) one.onTap?.()
    },
  }
}
