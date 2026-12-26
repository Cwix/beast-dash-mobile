import { afterAll, beforeAll, expect, setDefaultTimeout, test } from 'bun:test';
import { rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createApi, type Api } from '../../src/core/api';
import { pair } from '../../src/core/client';
import { realServer, type RealServer } from '../../tools/real-server';
import { tail, testPorts, until } from './ports';

setDefaultTimeout(40_000);

const ROOT = path.join(import.meta.dir, '..', '..');
const CAPTURE = path.join(import.meta.dir, 'capture.gen.ts');
const EVENTS = ['snapshot', 'delta', 'block', 'tool', 'tool-done', 'state', 'result', 'gone', 'inbox', 'pending', 'resolved'];
const TOOLS: [name: string, input: object, content: string, result?: object][] = [
  ['Bash', { command: 'echo one', description: 'Say one' }, 'one', { stdout: 'one', stderr: '' }],
  ['Edit', { file_path: '/tmp/a.txt', old_string: 'one', new_string: 'two' }, 'ok', { structuredPatch: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ['-one', '+two'] }] }],
  ['Write', { file_path: '/tmp/b.txt', content: 'one\ntwo' }, 'ok', { type: 'create' }],
  ['Read', { file_path: '/tmp/a.txt' }, '1\tone', { file: { numLines: 1 } }],
  ['Grep', { pattern: 'one', path: '/tmp' }, 'a.txt', { numFiles: 1 }],
  ['Agent', { description: 'Look around', prompt: 'Look around', subagent_type: 'general-purpose' }, 'Nothing there'],
  ['WebFetch', { url: 'https://example.invalid/', prompt: 'Read' }, 'A page'],
  ['TodoWrite', { todos: [{ content: 'First', status: 'pending', activeForm: 'Doing' }] }, 'ok'],
  ['AskUserQuestion', { questions: [{ question: 'Which one?', header: 'Pick', options: [{ label: 'A', description: 'a' }, { label: 'B', description: 'b' }] }] }, 'A', { answers: { 'Which one?': 'A' } }],
];

let real: RealServer;
let api: Api;
const seen: { type: string; value: unknown }[] = [];

const keep = async (type: string, method: 'GET' | 'POST', route: string, body?: unknown) => {
  const reply = await real.call(method, route, body);
  seen.push({ type, value: reply.body });
  return reply.body;
};

beforeAll(async () => {
  real = await realServer();
  const ports = testPorts();
  const server = await pair(ports, real.url, await real.code(), 'e2e');
  if ('error' in server) throw new Error(server.message);
  api = createApi(ports, server);
});

afterAll(async () => {
  rmSync(CAPTURE, { force: true });
  await real?.close();
});

test('what the server sends fits the types in contract.ts', async () => {
  const events = await tail(signal => api.events(signal));
  const chat = await real.newChat();
  const live = await tail(signal => api.live(chat.name, signal));
  const ends = () => live.events.filter(event => event.name === 'result').length;
  const say = async (text: string) => {
    const before = ends();
    await keep('WriteReply', 'POST', 'send', { session: chat.name, text });
    return before + 1;
  };
  const answer = async (body: object) => {
    const request = await until('an ask', () => live.live().pending[0]);
    await until('the ask in the state', async () => JSON.stringify((await real.call('GET', 'state')).body).includes(request.rid));
    await keep('DashState', 'GET', 'state');
    await keep('WriteReply', 'POST', 'hl-answer', { session: chat.name, rid: request.rid, ...body });
    seen.push({ type: 'WriteReply', value: (await real.call('POST', 'hl-answer', { session: chat.name, rid: request.rid, ...body })).body });
  };
  await keep('VersionInfo', 'GET', 'version');
  await keep('PairMode', 'GET', 'pair');
  for (const [text, body] of [['hello there', null], ['slow', null], ['perm', { decision: 'allow' }], ['ask', { decision: 'allow', answers: { 'Which color?': 'Red' } }], ['exitplan', { decision: 'deny' }]] as const) {
    const count = await say(text);
    if (body) await answer(body);
    await until(`the end of ${text}`, () => ends() >= count);
  }
  const count = await say('hang');
  const { job } = await keep('WriteReply', 'POST', 'schedule', { session: chat.name, prompts: ['later'], whenFree: true });
  await keep('DashState', 'GET', 'state');
  await keep('WriteReply', 'POST', 'schedule-remove', { id: job.id });
  await keep('WriteReply', 'POST', 'key', { session: chat.name, key: 'esc' });
  await until('the stop', () => ends() >= count);
  await keep('TranscriptPage', 'GET', `transcript/${chat.name}?n=40`);
  await keep('TranscriptPage', 'GET', 'transcript/claude-nobody?n=40');
  await keep('PastPage', 'GET', `transcript-past/${chat.name}?sid=${chat.sessionId}&before=&ts=0&n=3`);
  const seeded = await real.newChat();
  real.seed(
    seeded,
    [
      { type: 'user', message: { role: 'user', content: 'Do some work' } },
      ...TOOLS.flatMap(([name, input, content, toolUseResult], i) => [
        { type: 'assistant', message: { id: `msg-${i}`, role: 'assistant', model: 'claude-fake-1', content: [{ type: 'tool_use', id: `toolu_e2e_${i}`, name, input }] } },
        { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: `toolu_e2e_${i}`, content }] }, toolUseResult },
      ]),
      { type: 'system', subtype: 'turn_duration', durationMs: 4_000 },
    ].map(line => ({ ...line, timestamp: new Date().toISOString() })),
  );
  const page = await until('the seeded chat', async () => {
    const { body } = await real.call('GET', `transcript/${seeded.name}?n=40`);
    return body.turns?.length ? body : null;
  });
  seen.push({ type: 'TranscriptPage', value: page });
  for (const i of TOOLS.keys()) await keep('ToolDetail', 'GET', `transcript-tool?session=${seeded.name}&id=toolu_e2e_${i}`);
  expect(await api.tool('toolu_unknown', { session: seeded.name })).toMatchObject({ ok: false });
  await keep('NewChatReply', 'POST', 'chat-new', { cwd: real.project, text: 'hello' });
  await keep('PushKey', 'GET', 'push/key');
  await keep('VoiceStatus', 'GET', 'transcribe');
  live.close();
  events.close();
  for (const { name, body } of live.events) if (EVENTS.includes(name)) seen.push({ type: 'LiveEvent', value: body });
  for (const { name, body } of events.events) {
    if (name === 'state') seen.push({ type: 'DashState', value: body });
    if (name === 'patch') seen.push({ type: 'StatePatch', value: body });
  }

  const unique = [...new Map(seen.map(one => [JSON.stringify(one), one])).values()];
  const types = [...new Set(unique.map(one => one.type))];
  const lines = unique.map(({ type, value }, i) => `const v${i} = lit(${JSON.stringify(value)});\nexport const c${i}: Deep<${type}> = v${i};`);
  writeFileSync(
    CAPTURE,
    [
      `import type { ${types.join(', ')} } from '../../src/core/contract';`,
      'type Deep<T> = T extends (infer E)[] ? readonly Deep<E>[] : T extends object ? { readonly [K in keyof T]: Deep<T[K]> } : T;',
      'const lit = <const T>(value: T): T => value;',
      ...lines,
    ].join('\n'),
  );
  if (process.env.E2E_CAPTURE) writeFileSync(process.env.E2E_CAPTURE, JSON.stringify({ seen: unique, events: live.events, dash: [...new Set(events.events.map(event => event.name))] }));
  const check = Bun.spawnSync([process.execPath, 'x', 'tsc', '-p', path.join(import.meta.dir, 'tsconfig.json'), '--noEmit'], { cwd: ROOT });
  const errors = check.stdout.toString().split(/\n(?=\S)/).filter(error => error.includes('capture.gen.ts'));
  const problems = [...new Set(errors.map(error => error.trim().split('\n').at(-1)!.trim().slice(0, 400)))];
  expect(types).toHaveLength(12);
  expect(problems).toEqual([]);
});
