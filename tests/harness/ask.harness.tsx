import { describe, expect, fn, it, render } from 'nitro-ui-harness'
import { asksOf } from '../../src/core/ask'
import type { PendingAsk, PendingRequest } from '../../src/core/contract'
import { Ask, type AskActions } from '../../src/ui/rows/Ask'
import type { RowActions } from '../../src/ui/rows/actions'

const S = 'claude-demo'
const AT = 1_700_000_000_000

const actions: RowActions = {
  copy: () => {},
  loadImage: () => Promise.reject(new Error('no image')),
  toolDetail: () => Promise.reject(new Error('no detail')),
  sendQueued: () => {},
  dequeue: () => {},
  editQueued: () => {},
  sendAgain: () => {},
  discard: () => {},
  renderAsk: () => null,
}

const pending: PendingRequest[] = [
  { rid: 'r1', kind: 'permission', tool: 'Bash', what: 'List', input: { command: 'ls -la', description: 'List files' }, at: AT },
  { rid: 'r2', kind: 'permission', tool: 'Bash', input: { command: Array.from({ length: 2000 }, (_, i) => `echo ${i}`).join('\n') }, at: AT + 1 },
  { rid: 'q1', kind: 'question', tool: 'AskUserQuestion', at: AT + 2, questions: [{ question: 'Which colour?', options: [{ label: 'Red', description: 'Warm' }, { label: 'Blue' }] }] },
  {
    rid: 'q2', kind: 'question', tool: 'AskUserQuestion', at: AT + 3, questions: [
      { question: 'Which parts?', multiSelect: true, options: [{ label: 'Top' }, { label: 'Base' }] },
      { question: 'Which name?', options: [] },
    ],
  },
  { rid: 'p1', kind: 'question', tool: 'ExitPlanMode', input: { plan: '# Plan\n\n1. One\n2. Two' }, at: AT + 4 },
]
const cards = asksOf(
  S, pending,
  [{ id: '1', kind: 'sudo', session: S, at: AT + 5 }],
  [{ id: '1', kind: 'login', session: S, text: 'Log in again', at: AT + 6 }],
)

const fakes = () => {
  const answer = fn(() => Promise.resolve({ ok: true as const }))
  const asks: AskActions = { draft: () => ({ picks: [], note: '' }), setDraft: () => {}, answer, openInBrowser: () => {} }
  return { answer, asks }
}

describe('Ask', () => {
  for (const ask of cards) {
    it(`draws the card ${ask.rid} on and off and answers nothing by itself`, async () => {
      const { answer, asks } = fakes()
      const view = await render(<Ask data={{ ask, enabled: true }} asks={asks} actions={actions} />)
      await view.rerender(<Ask data={{ ask, enabled: false }} asks={asks} actions={actions} />)
      expect(answer).not.toHaveBeenCalled()
    })
  }

  it('reads the draft of the new request when the card changes in place', async () => {
    const { answer, asks } = fakes()
    const draft = fn((_: string) => ({ picks: [], note: 'typed' }))
    const card = (ask: PendingAsk) => <Ask data={{ ask, enabled: true }} asks={{ ...asks, draft }} actions={actions} />
    const view = await render(card(cards[0]!))
    await view.rerender(card(cards[1]!))
    expect(draft).toHaveBeenCalledWith('r1')
    expect(draft).toHaveBeenCalledWith('r2')
    expect(answer).not.toHaveBeenCalled()
  })
})
