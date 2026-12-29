import { describe, expect, fn, it, render, waitFor } from 'nitro-ui-harness'
import type { OutboxItem, Server, Session, Turn } from '../../src/core/contract'
import { ChatMenu } from '../../src/ui/ChatMenu'
import { TitleCapsule } from '../../src/ui/kit'
import { createScreen, Tree } from './screen'

const server = { url: 'http://demo', token: '', name: 'Demo' } as Server

const session = (state: 'idle' | 'working') => ({ name: 'claude-demo', claude: { state, mode: 'chat', model: 'claude-opus-5-6', ctx: { used: 124_000, window: 200_000, compactAt: 167_000 } } }) as Session

const turn: Turn = {
  id: 'a1', role: 'assistant', ts: 1000, answered: true,
  steps: [
    { k: 'text', text: '## Looking\n\nI read the **checkout** first.\n\n- the cart\n- the address\n\n> a note from the code\n\n| file | lines |\n|---|---|\n| Cart.tsx | 40 |' },
    { k: 'tool', id: 't1', name: 'Read', what: 'Read Cart.tsx', done: true },
    { k: 'text', text: '## Done\n\nThe total is right now.\n\n- one test added', end: true },
  ],
}

const menu = (state: 'idle' | 'working', write = fn(() => Promise.resolve({ kind: 'ok' as const, reply: { ok: true } })), codex = false, outbox: OutboxItem[] = []) => (
  <ChatMenu server={server} session={session(state)} turns={[turn]} link="live" write={write} copy={() => {}} report={async () => {}} demo codex={codex} api={() => ({ codexModels: () => Promise.reject(new Error('no models')) })} ports={{ newId: () => 'id-1', now: Date.now }} working={state === 'working'} outbox={outbox} queued={[]} onClose={() => {}} onKilled={() => {}} />
)

describe('context', () => {
  it('shows the meter in the title only when the chat reports its context', async () => {
    const screen = createScreen()
    const view = await render(<Tree ref={screen.ref}><TitleCapsule title="Checkout" project={null} runs="Opus 5.6 · high" ctx={{ used: 124_000, window: 200_000 }} link="live" savedAt={null} onPress={() => {}} /></Tree>)
    expect(screen.text()).toContain('124k')
    expect(screen.has('Menu, Checkout, Opus 5.6 · high, context 62%')).toBe(true)
    await view.rerender(<Tree ref={screen.ref}><TitleCapsule title="Checkout" project={null} runs="Opus 5.6 · high" link="live" savedAt={null} onPress={() => {}} /></Tree>)
    expect(screen.text()).not.toContain('124k')
  })

  it('asks before it clears and sends /clear once', async () => {
    const screen = createScreen()
    const write = fn(() => Promise.resolve({ kind: 'ok' as const, reply: { ok: true } }))
    await render(<Tree ref={screen.ref}>{menu('idle', write)}</Tree>)
    expect(screen.text()).toContain('Context · 124k of 200k · 62%')
    await screen.tap('Clear')
    expect(write).not.toHaveBeenCalled()
    await screen.tap('Clear context')
    await waitFor(() => expect(write).toHaveBeenCalledTimes(1))
    expect(write).toHaveBeenCalledWith('send', { session: 'claude-demo', text: '/clear', msgId: 'id-1' })
  })

  it('keeps Compact and Clear off while a reply is being written and says why', async () => {
    const screen = createScreen()
    await render(<Tree ref={screen.ref}>{menu('working')}</Tree>)
    expect(screen.text()).toContain('Wait until Claude is idle')
    await expect(screen.tap('Compact', 500)).rejects.toThrow()
  })

  it('keeps Compact and Clear off while a message is on its way and says why', async () => {
    const screen = createScreen()
    await render(<Tree ref={screen.ref}>{menu('idle', undefined, false, [{ id: '1', session: 'claude-demo', text: 'Go on', mode: 'now', state: 'unconfirmed', at: 1000, error: 'Not confirmed' }])}</Tree>)
    expect(screen.text()).toContain('Wait until your last message has gone out')
    await expect(screen.tap('Compact', 500)).rejects.toThrow()
    await expect(screen.tap('Clear', 500)).rejects.toThrow()
  })

  it('offers no Compact for a Codex chat', async () => {
    const screen = createScreen()
    await render(<Tree ref={screen.ref}>{menu('idle', undefined, true)}</Tree>)
    expect(screen.has('Compact')).toBe(false)
    expect(screen.has('Clear')).toBe(true)
  })
})
