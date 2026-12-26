import { describe, expect, mock, test } from 'bun:test'
import type { ClaudeState, Project, Session } from '../src/core/contract'

mock.module('nitro-ui-core', () => ({ Platform: { OS: 'ios' } }))
mock.module('app-bdchrome', () => ({ BDChrome: { osVersion: () => 26, fontScale: () => 1 } }))

const { nextWaiting } = await import('../src/ui/next')

const projects: Project[] = [
  { id: 'w', name: 'workshop-app', path: '/w', org: 'Workshop' },
  { id: 'h', name: 'home-app', path: '/h', org: 'Home' },
]

const chat = (name: string, project: string | null, state: ClaudeState, kind?: string): Session => ({
  name,
  project,
  claude: { state, ask: kind ? { rid: name, kind, at: 1 } : null },
})

const sessions = [
  chat('loose', null, 'permission'),
  chat('question', 'w', 'permission', 'question'),
  chat('busy', 'w', 'working'),
  chat('permission', 'h', 'permission', 'permission'),
]

describe('nextWaiting', () => {
  test('counts permissions and questions and opens the first in list order', () => {
    expect(nextWaiting(sessions, projects)).toEqual({ count: 3, name: 'permission' })
  })

  test('leaves the excluded chat out and goes on from it, around the end of the list', () => {
    expect(nextWaiting(sessions, projects, 'permission')).toEqual({ count: 2, name: 'question' })
    expect(nextWaiting(sessions, projects, 'question')).toEqual({ count: 2, name: 'loose' })
    expect(nextWaiting(sessions, projects, 'loose')).toEqual({ count: 2, name: 'permission' })
    expect(nextWaiting(sessions, projects, 'busy')).toEqual({ count: 3, name: 'loose' })
  })

  test('an unknown excluded chat changes nothing', () => {
    expect(nextWaiting(sessions, projects, 'gone')).toEqual({ count: 3, name: 'permission' })
  })

  test('the other states do not wait for you', () => {
    const states: ClaudeState[] = ['working', 'background', 'needs-you', 'error', 'limit', 'idle', 'ended', 'unknown']
    const others: Session[] = [...states.map((state) => chat(state, 'h', state)), { name: 'shell' }]
    expect(nextWaiting(others, projects)).toEqual({ count: 0, name: null })
  })

  test('the only waiting chat has no next one', () => {
    expect(nextWaiting([chat('only', 'h', 'permission')], projects, 'only')).toEqual({ count: 0, name: null })
  })
})
