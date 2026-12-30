import { afterAll, beforeAll, describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import { View } from 'nitro-ui-renderer'
import { createApi } from '../../src/core/api'
import { pair } from '../../src/core/client'
import type { Connection, PlanDetail, PlanSummary, PlanTaskStatus, Server } from '../../src/core/contract'
import type { Outbox, Write } from '../../src/core/outbox'
import type { Plans } from '../../src/core/plans'
import { ports } from '../../src/platform/ports'
import { Icon } from '../../src/ui/kit'
import { Bar } from '../../src/ui/Meter'
import { Plan } from '../../src/ui/Plan'
import { planData } from '../../src/ui/Plans'
import { color } from '../../src/ui/theme'
import { createScreen, Tree } from './screen'

const URL = 'http://127.0.0.1:8799'
const nothing = () => {}

const task = (id: string, status: PlanTaskStatus) => ({ id, title: `Step ${id}`, status, model: 'sonnet', gate: null, body: '', by: [], started: null, finished: null })

const detail = {
  id: 'shop/search',
  topic: 'search-v2',
  title: 'Search v2',
  sessions: ['claude-shop'],
  status: 'active',
  complete: false,
  finished: false,
  done: 3,
  total: 8,
  pct: 38,
  now: null,
  phase: { n: 2, of: 2, name: 'API', done: 1, total: 6 },
  waiting: [{ id: 'q1', q: 'Which currency is the default?', blocks: ['T6'], asked: null }],
  phases: [
    { n: 1, name: 'Index', intro: '', done: 2, total: 2, tasks: [task('T1', 'done'), task('T2', 'done')] },
    { n: 2, name: 'API', intro: '', done: 1, total: 6, tasks: [task('T3', 'done'), task('T4', 'doing'), task('T5', 'failed'), task('T6', 'blocked'), task('T7', 'todo'), task('T8', 'skipped')] },
  ],
} as unknown as PlanDetail

const sessions = [{ name: 'claude-shop', claude: { mode: 'chat', state: 'working' } }]
let state: object = { claude: { planAuto: {}, schedule: [] } }
const listeners = new Set<() => void>()
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
const connection = { subscribe, link: () => 'live', sessions: () => sessions, state: () => state } as unknown as Connection
const turned: unknown[] = []
const written: unknown[] = []
const sent: string[] = []
const outbox = { send: async (_: string, text: string) => { sent.push(text); return { state: 'sent' } } } as unknown as Pick<Outbox, 'send' | 'draft' | 'setDraft'>
const write = (async (path: string, body: { prompts: string[] }) => {
  written.push([path, body])
  state = { claude: { planAuto: {}, schedule: [{ session: 'claude-shop', prompts: body.prompts, state: 'waiting' }] } }
  for (const fn of [...listeners]) fn()
  return { kind: 'ok', reply: { ok: true } }
}) as unknown as Write
const plans = {
  subscribe: () => nothing,
  detail: () => detail,
  error: () => null,
  open: nothing,
  close: nothing,
  refresh: async () => {},
  chatOf: () => 'claude-shop',
  auto: async (...call: unknown[]) => {
    turned.push(call)
    state = { claude: { planAuto: call[2] ? { 'claude-shop': { topic: 'search-v2', tries: 0 } } : {}, schedule: [] } }
    for (const fn of [...listeners]) fn()
    return { ok: true, note: null }
  },
  answered: () => 0,
  draft: () => '',
  failure: () => null,
} as unknown as Plans

let server: Server
let list: PlanSummary[]

beforeAll(async () => {
  const paired = await pair(ports, URL, 'BEAST234', 'Harness')
  if ('error' in paired) throw new Error(paired.message)
  server = paired
  const reply = await createApi(ports, server).plans()
  if (!reply.ok) throw new Error(reply.error)
  list = reply.data.plans
})

afterAll(async () => {
  await ports.secrets.write(null)
})

describe('plans', () => {
  it('says where a plan stands', () => {
    const [running, waiting] = ['northwind-app/offline-orders', 'atlas-api/webhooks'].map((id) => planData(list.find((plan) => plan.id === id)!, { open: nothing, first: true, last: true }))
    expect(running!.line).toBe('Phase 2 of 3 · now T3')
    expect(running!.tint).toBe(color.amber)
    expect(waiting!.line).toContain('waiting on you')
  })

  it('shows one bar, the percentage and every step state, without divider lines', async () => {
    const screen = createScreen()
    await render(<Tree ref={screen.ref}><Plan id={detail.id} connection={connection} plans={plans} write={write} outbox={outbox} newId={() => 'id'} actions={{} as never} onBack={nothing} onQuestions={nothing} /></Tree>)
    const views = () => screen.props(View)
    expect(screen.props(Bar).map(({ pct, tint }) => [pct, tint])).toEqual([[38, color.green]])
    expect(screen.text()).toContain('3 of 8 steps · Phase 2 of 2')
    await waitFor(() => expect(screen.has('T4, Step T4, doing')).toBe(true))
    for (const [id, status] of [['T3', 'done'], ['T5', 'failed'], ['T6', 'blocked'], ['T7', 'todo'], ['T8', 'skipped']]) expect(screen.has(`${id}, Step ${id}, ${status}`)).toBe(true)
    await screen.tap('Phase 1 · Index, 2 of 2 done')
    await waitFor(() => expect(screen.has('T1, Step T1, done')).toBe(true))
    expect(screen.props(Icon).filter((props) => props.name === 'check' && props.size === 16)).toHaveLength(1)
    expect(views().filter((props) => props.style?.background === color.surface3)).toHaveLength(1)
  })

  it('runs to the end, clears and continues, and takes a change', async () => {
    const screen = createScreen()
    await render(<Tree ref={screen.ref}><Plan id={detail.id} connection={connection} plans={plans} write={write} outbox={outbox} newId={() => 'id'} actions={{} as never} onBack={nothing} onQuestions={nothing} /></Tree>)
    await screen.tap('Clear and continue')
    await waitFor(() => expect(screen.has('Clear and continue')).toBe(false))
    expect(written).toHaveLength(1)
    expect(screen.text()).toContain('Clears and continues when Claude is free')
    await screen.tap('Run to the end, off')
    await waitFor(() => expect(screen.has('Run to the end, on')).toBe(true))
    expect(screen.text()).toContain('5 steps left')
    expect(screen.has('Clear and continue')).toBe(false)
    await screen.tap('Run to the end, on')
    await waitFor(() => expect(screen.has('Run to the end, off')).toBe(true))
    expect(turned).toEqual([['claude-shop', 'search-v2', true], ['claude-shop', 'search-v2', false]])
    await screen.tap('Edit plan')
    await screen.tap('Send to Claude')
    await waitFor(() => expect(screen.text()).toContain('Sent. Claude updates the plan in its chat.'))
    expect(sent[0]!.startsWith('Update the plan search-v2')).toBe(true)
  })
})
