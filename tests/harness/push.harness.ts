import { BDPlatform } from 'app-bdplatform'
import { BDPush } from 'app-bdpush'
import { beforeEach, describe, expect, it } from 'nitro-ui-harness'

const push = new BDPush()

describe('BDPush', () => {
  beforeEach(() => new BDPlatform().writeSecret('server', undefined))

  it('does not register before the phone is paired', async () => {
    expect(await push.registerPhone(true)).toEqual({ state: 'off', message: 'Pair this phone first.' })
  })

  it('is off after unregister', async () => {
    expect((await push.unregisterPhone()).state).toBe('off')
  })

  it('has no opened push without a tap', () => {
    const subscription = push.addOnOpenedListener(() => {})
    expect(push.takeOpened()).toBeUndefined()
    subscription.remove()
  })

  it('takes the chat on screen and clears its pushes', () => {
    push.setActiveChat('claude-demo-app')
    push.clear('claude-demo-app')
    push.setActiveChat(undefined)
  })
})
