import { afterAll, beforeAll, describe, expect, it } from 'nitro-ui-harness'
import { createApi } from '../../src/core/api'
import { pair } from '../../src/core/client'
import type { PlanSummary, Server } from '../../src/core/contract'
import { ports } from '../../src/platform/ports'
import { planData, planItems } from '../../src/ui/Plans'
import { color } from '../../src/ui/theme'

const URL = 'http://127.0.0.1:8799'
const nothing = () => {}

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

const items = (plans: PlanSummary[] | null, error: string | null, live: boolean) => planItems({ plans, error, live, open: nothing, retry: nothing })

const keys = (plans: PlanSummary[] | null, error: string | null, live: boolean) => items(plans, error, live).map((item) => item.key)

describe('plans', () => {
  it('puts the running plans first, then the waiting and the finished ones', () => {
    expect(keys(list, null, true)).toEqual([
      'title',
      'section:Running',
      'northwind-app/offline-orders',
      'section:Waiting',
      'atlas-api/webhooks',
      'section:Finished',
      'tide-table/print-view',
    ])
  })

  it('says where a plan stands', () => {
    const [running, waiting] = ['northwind-app/offline-orders', 'atlas-api/webhooks'].map((id) => planData(list.find((plan) => plan.id === id)!, { open: nothing, first: true, last: true }))
    expect(running!.line).toBe('Phase 2 of 3 · now T3')
    expect(running!.tint).toBe(color.amber)
    expect(waiting!.line).toContain('waiting on you')
  })

  it('has a state for loading, no plans, an error and no connection', () => {
    expect(keys(null, null, true)).toEqual(['title', 'loading'])
    expect(keys([], null, true)).toEqual(['title', 'empty'])
    expect(keys(null, 'Server error', true)).toEqual(['title', 'error'])
    expect(keys(null, null, false)).toEqual(['title', 'offline'])
  })
})
