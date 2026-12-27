import { afterAll, beforeAll, describe, expect, it } from 'nitro-ui-harness'
import { createApi } from '../../src/core/api'
import { pair } from '../../src/core/client'
import type { PlanSummary, Server } from '../../src/core/contract'
import { ports } from '../../src/platform/ports'
import { planData } from '../../src/ui/Plans'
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

describe('plans', () => {
  it('says where a plan stands', () => {
    const [running, waiting] = ['northwind-app/offline-orders', 'atlas-api/webhooks'].map((id) => planData(list.find((plan) => plan.id === id)!, { open: nothing, first: true, last: true }))
    expect(running!.line).toBe('Phase 2 of 3 · now T3')
    expect(running!.tint).toBe(color.amber)
    expect(waiting!.line).toContain('waiting on you')
  })
})
