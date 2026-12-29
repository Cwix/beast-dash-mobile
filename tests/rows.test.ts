import { describe, expect, test } from 'bun:test'
import type { ChatState, Row, Step, ToolStep, Turn } from '../src/core/contract'
import { copyTextOf, durationText, groupSummary, picturesOf, rowsOf, toolLook } from '../src/core/rows'

let chats = 0
let turns = 0

const state = (more: Partial<ChatState> = {}): ChatState => ({
  name: `chat-${++chats}`,
  link: 'live',
  connected: true,
  loaded: true,
  savedAt: null,
  error: null,
  sessionId: null,
  cwd: null,
  turns: [],
  older: 'none',
  live: null,
  working: false,
  since: null,
  asks: [],
  queued: [],
  outbox: [],
  ...more,
})

const user = (text: string, ts = 1000): Turn => ({ id: `u${++turns}`, role: 'user', ts, text })
const claude = (steps: Step[], more: Partial<Turn> = {}): Turn => ({ id: `a${++turns}`, role: 'assistant', ts: 100_000, steps, ...more })
const say = (text: string): Step => ({ k: 'text', text })
const tool = (id: string, name: string, more: Partial<ToolStep> = {}): ToolStep => ({ k: 'tool', id, name, what: name, done: true, ...more })
const keys = (rows: Row[]) => rows.map(r => r.key)
const kinds = (rows: Row[]) => rows.map(r => r.kind)

describe('rowsOf', () => {
  test('gives only the end row for an empty chat', () => {
    expect(rowsOf(state())).toEqual([{ key: 'end', kind: 'end', hash: expect.any(String), data: { working: false, since: null } }])
  })

  test('lists the pictures of a chat in order, each once and without videos', () => {
    const turns = [claude([say('![x](/a.png) and /clip.mp4'), tool('t1', 'Read'), say('> ![q](/b.jpg)')]), user('q'), claude([say('![x](/a.png) ![c](/c.webp)')])]
    expect(picturesOf(state({ turns }))).toEqual(['/a.png', '/b.jpg', '/c.webp'])
  })

  test('has unique keys', () => {
    const rows = rowsOf(state({ turns: [user('q'), claude([say('a\n\nb ![x](/a.png) /b.png'), tool('t1', 'Read'), say('c'), { k: 'text', text: 'boom', failed: true }], { dur: 1000 })] }))
    expect(new Set(keys(rows)).size).toBe(rows.length)
  })

  test('keeps keys while an answer grows and changes only the last hash', () => {
    const source = 'First.\n\n```ts\nconst a = 1\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n- x\n- y\n\nLast ![p](/p.png) words.'
    const s = state({ turns: [user('q')] })
    let before: Row[] = []
    for (let i = 1; i <= source.length; i++) {
      const rows = rowsOf({ ...s, live: { id: 'L1', startedAt: 100_000, steps: [say(source.slice(0, i))] } }).slice(0, -1)
      const stable = before.slice(0, -2)
      expect(keys(rows).slice(0, stable.length)).toEqual(keys(stable))
      expect(rows.slice(0, stable.length).map(r => r.hash)).toEqual(stable.map(r => r.hash))
      before = rows
    }
  })

  test('keeps keys and hashes when the live answer becomes a finished turn', () => {
    const s = state({ turns: [user('q')] })
    const steps: Step[] = [say('Looking.'), tool('t1', 'Read', { file: '/a/b.ts' }), tool('t2', 'Bash', { cmd: 'ls' }), say('Done.\n\n- a')]
    const live = rowsOf({ ...s, live: { id: 'L2', startedAt: 100_000, steps } })
    const done = rowsOf({ ...s, turns: [...s.turns, claude(steps, { ts: 99_000, dur: 5000 })] })
    expect(keys(done).slice(0, live.length - 1)).toEqual(keys(live).slice(0, -1))
    expect(done.slice(0, live.length - 1).map(r => r.hash)).toEqual(live.slice(0, -1).map(r => r.hash))
    expect(done.at(-2)).toMatchObject({ kind: 'event', data: { text: 'worked 5s' } })  })

  test('keeps the key of the finished turn after older turns come in', () => {
    const s = state({ turns: [user('q')] })
    rowsOf({ ...s, live: { id: 'L3', startedAt: 100_000, steps: [say('x')] } })
    const answer = claude([say('x')])
    const done = rowsOf({ ...s, turns: [...s.turns, answer] })
    const older = rowsOf({ ...s, turns: [user('old', 1), ...s.turns, answer] })
    expect(keys(older).slice(1)).toEqual(keys(done))
  })

  test('hides the half written turn of the transcript while the answer is live', () => {
    const rows = rowsOf(state({ turns: [user('q'), claude([say('half')])], live: { id: 'L4', startedAt: 100_000, steps: [say('half and more')] } }))
    expect(kinds(rows)).toEqual(['user', 'para', 'end'])
  })

  test('changes a hash only when its row changes', () => {
    const question = user('q')
    const answer = claude([say('a'), say('b')])
    const one = rowsOf(state({ turns: [question, answer] }))
    const two = rowsOf(state({ turns: [{ ...question }, { ...answer, steps: [say('a'), say('c')] }] }))
    expect(two.map((r, i) => r.hash === one[i]!.hash)).toEqual([true, true, false, true])
  })

  test('groups consecutive tools and leaves a single one alone', () => {
    const rows = rowsOf(state({ turns: [claude([tool('t1', 'Bash'), tool('t2', 'Read'), say('x'), tool('t3', 'Grep', { done: false })])] }))
    expect(rows.flatMap(r => (r.kind === 'tools' ? [[r.data.steps.length, r.data.live]] : []))).toEqual([[2, false], [1, true]])
  })

  test('keeps the key when a single tool grows into a group', () => {
    const s = state()
    const one = rowsOf({ ...s, live: { id: 'L5', startedAt: 1, steps: [tool('t1', 'Bash')] } })
    const two = rowsOf({ ...s, live: { id: 'L5', startedAt: 1, steps: [tool('t1', 'Bash'), tool('t2', 'Bash')] } })
    expect(two[0]!.key).toBe(one[0]!.key)
    expect(two[0]!.hash).not.toBe(one[0]!.hash)
  })

  test('a question that has no words yet makes no row, its card shows it', () => {
    const rows = rowsOf(state({ turns: [claude([tool('t1', 'AskUserQuestion')])] }))
    expect(rows.filter((r) => r.kind === 'tools')).toEqual([])
  })

  test('never folds a question or a to-do list', () => {
    const rows = rowsOf(state({ turns: [claude([tool('t1', 'Bash'), tool('t2', 'AskUserQuestion', { qs: ['?'] }), tool('t3', 'TodoWrite', { todos: [{ c: 'a', s: 'pending' }] }), tool('t4', 'Bash')])] }))
    expect(rows.filter(r => r.kind === 'tools').length).toBe(4)
  })

  test('shows a failed step as an error event and unknown kinds as plain text', () => {
    const rows = rowsOf(state({ turns: [claude([{ k: 'text', text: 'API Error', failed: true }, { k: 'mystery', text: '**raw**' } as unknown as Step, { k: 'other' } as unknown as Step])] }))
    expect(rows[0]).toMatchObject({ kind: 'event', data: { tone: 'error', text: 'API Error' } })
    expect(rows[1]).toMatchObject({ kind: 'para', data: { runs: [{ text: '**raw**' }] } })
    expect(rows[2]).toMatchObject({ kind: 'para', data: { runs: [{ text: 'other' }] } })
  })

  test('turns event, shell and unknown roles into rows', () => {
    const rows = rowsOf(state({
      turns: [
        { id: 'e1', role: 'event', text: 'Request interrupted', status: 'interrupted' },
        { id: 'e2', role: 'event', text: 'agent failed', status: 'failed' },
        { id: 's1', role: 'shell', text: 'ls', out: 'a' },
        { id: 'x1', role: 'other' as Turn['role'], text: 'hello' },
        { id: 'x2', role: 'other' as Turn['role'] },
      ],
    }))
    expect(rows.slice(0, -1)).toMatchObject([
      { data: { text: 'interrupted', tone: 'plain' } },
      { data: { text: 'agent failed', tone: 'error' } },
      { data: { text: '! ls', out: 'a', tone: 'shell' } },
      { kind: 'para' },
    ])
  })

  test('orders sent messages, the live answer, requests and the queue', () => {
    const item = { id: 'o1', session: 's', text: 'now', mode: 'now' as const, state: 'sent' as const, at: 1, error: null }
    const s = state({
      turns: [user('q')],
      live: { id: 'L6', startedAt: 100_000, steps: [say('x')] },
      asks: [{ kind: 'secret', rid: 'r1', at: 1, what: 'a key', sudo: false, note: null, command: null, where: null }],
      outbox: [item, { ...item, id: 'o2', mode: 'queue' }],
      queued: [{ id: 'm1', text: 'later', at: 2, from: 'schedule' }],
      link: 'stale',
    })
    const rows = rowsOf(s)
    expect(kinds(rows)).toEqual(['user', 'outbox', 'para', 'ask', 'outbox', 'outbox', 'end'])
    expect(rows[3]).toMatchObject({ key: 'ask:r1', data: { enabled: false, refusable: true } })
    expect(rowsOf({ ...s, link: 'offline', connected: false })[3]).toMatchObject({ data: { enabled: false, refusable: false } })
    expect(rowsOf({ ...s, link: 'live' })[3]!.hash).not.toBe(rows[3]!.hash)
  })

  test('gives the text a long press copies', () => {
    const rows = rowsOf(state({ turns: [user('hi'), claude([say('- a\n\n```\nb\nc\n```\n\n| x | y |\n|---|---|\n| 1 | 2 |'), tool('t1', 'Bash', { cmd: 'ls -l' })])] }))
    expect(rows.map(copyTextOf)).toEqual(['hi', '• a', 'b\nc', 'x\ty\n1\t2', 'ls -l', ''])
  })

  const dimmed = (rows: Row[]) => rows.flatMap(r => (r.kind !== 'tools' && r.kind !== 'end' && 'dim' in r.data ? [copyTextOf(r)] : []))
  const last: Step = { k: 'text', text: 'Done.', end: true }

  test('dims the texts written while working once the answer is in', () => {
    const working = claude([say('Looking.'), tool('t1', 'Read'), say('Found it.'), last])
    const before = rowsOf(state({ turns: [working] }))
    expect(dimmed(before)).toEqual([])
    const after = rowsOf(state({ turns: [{ ...working, answered: true }] }))
    expect(dimmed(after)).toEqual(['Looking.', 'Found it.'])
    expect(after.map(copyTextOf)).toEqual(['Looking.', 'Read', 'Found it.', 'Done.', ''])
    expect(after[0]!.key).toBe(before[0]!.key)
    expect(after[0]!.hash).not.toBe(before[0]!.hash)
  })

  test('dims nothing that the server does not call answered, and never a live answer', () => {
    expect(dimmed(rowsOf(state({ turns: [claude([say('Looking.'), tool('t1', 'Read'), say('Done.')])] })))).toEqual([])
    expect(dimmed(rowsOf(state({ live: { id: 'live', startedAt: 500_000, steps: [say('Looking.'), tool('t1', 'Read')] } as ChatState['live'] })))).toEqual([])
  })
})

describe('tool wording', () => {
  test('matches the web', () => {
    expect(toolLook(tool('1', 'Edit', { file: '/a/b.ts' })).label).toBe('file edited: b.ts')
    expect(toolLook(tool('1', 'Write', { file: '/a/c.ts', created: true })).label).toBe('file created: c.ts')
    expect(toolLook(tool('1', 'WebFetch', { url: 'https://example.com/a?b' })).label).toBe('Fetch example.com')
    expect(toolLook(tool('1', 'mcp__claude_ai_Some_Docs__read_page')).label).toBe('Some Docs · read page')
    expect(toolLook(tool('1', 'Grep', { pattern: 'x', count: 3 })).meta).toBe('3 hits')
    expect(groupSummary([tool('1', 'Bash'), tool('2', 'Bash'), tool('3', 'Edit'), tool('4', 'Read'), tool('5', 'Grep'), tool('6', 'Skill'), tool('7', 'NewTool'), tool('8', 'Other')])).toBe('ran 2 commands · edited a file · read a file · searched · used a skill, NewTool +1')
  })

  test('names a running tool by the text the live stream sends', () => {
    const running = { Bash: 'Run the tests', Read: 'Read a.ts', Edit: 'Edit a.ts', Write: 'Write a.ts', NotebookEdit: 'NotebookEdit a.ipynb', Grep: 'Grep total', Glob: 'Glob *.ts', Agent: 'Agent: look around', WebSearch: 'Search bun test', WebFetch: 'Fetch example.com' }
    for (const [name, what] of Object.entries(running)) expect(toolLook({ k: 'tool', id: '1', name, what, done: false }).label).toBe(what)
  })

  test('writes durations', () => {
    expect([durationText(4000), durationText(125_000), durationText(3_720_000)]).toEqual(['4s', '2m 05s', '1h 2m'])
  })
})
