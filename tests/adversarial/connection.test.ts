import { expect, test } from 'bun:test';
import { pair } from '../../src/core/client';
import { createConnection } from '../../src/core/connection';
import type { DashState } from '../../src/core/contract';
import { SERVER, Secrets, Stream, TOKEN, cut, rng, seeds, settle, watchLogs, world, type Handler } from './kit';

const session = (name: string, state: string) => ({ name, claude: { state } });

const board = () => {
  const model = {
    seq: 1,
    state: { host: { hostname: 'h' }, settings: {}, projects: [], runtime: { ts: 1, sessions: [session('one', 'idle'), session('two', 'working')] }, claude: {} } as unknown as DashState,
    open: [] as Stream[],
    down: false,
    refuse: null as null | number,
    version: { v: '1' } as Record<string, unknown>,
  };
  const handler: Handler = (_, path) => {
    if (model.down) throw new Error('network is down');
    if (path === '/api/version') return { json: model.version };
    if (path === '/api/events') {
      if (model.refuse) return { status: model.refuse, json: { pair: true } };
      const stream = new Stream();
      stream.event('state', { ...model.state, seq: model.seq });
      model.open.push(stream);
      return { stream };
    }
    return { status: 404, json: {} };
  };
  const live = () => model.open.filter((s) => !s.closed);
  return { model, handler, live };
};

const shown = (state: DashState | null) => JSON.stringify(state?.runtime.sessions);

test('whatever happens to the stream, "live" always means the state the server has', async () => {
  for (const seed of seeds(120)) {
    const r = rng(seed);
    const { model, handler, live } = board();
    const w = world(handler);
    const connection = createConnection(w.ports);
    let wanted = shown(model.state);
    connection.start();
    await settle();
    let tainted = false;
    const steps: string[] = [];
    const change = () => {
      const from = model.seq++;
      const state = `s${model.seq}ž`;
      const at = r.int(2);
      const next = structuredClone(model.state);
      next.runtime.sessions[at]!.claude = { state } as never;
      model.state = next;
      wanted = shown(next);
      return `event: patch\ndata: ${JSON.stringify({ from, to: model.seq, ops: [[['runtime', 'sessions', String(at), 'claude', 'state'], state]] })}\n\n`;
    };
    for (let i = 0; i < 40; i++) {
      const action = r.pick(['patch', 'patch', 'patch', 'lost', 'twice', 'swap', 'half', 'drop', 'end', 'background', 'active', 'sleep', 'wait', 'down', 'up', 'junk', 'ping', 'stop', 'retry']);
      steps.push(action);
      const to = live();
      const push = (text: string, streams = to) => {
        for (const stream of streams) for (const part of cut(new TextEncoder().encode(text), r)) stream.push(part);
      };
      if (action === 'patch') push(change());
      if (action === 'lost') change();
      if (action === 'twice') {
        const patch = change();
        push(patch + patch);
      }
      if (action === 'swap') {
        const first = change();
        push(change() + first);
      }
      if (action === 'half') {
        push(change().slice(0, -5));
        for (const stream of to) stream.end();
      }
      if (action === 'drop') for (const stream of to) stream.fail();
      if (action === 'end') for (const stream of to) stream.end();
      if (action === 'junk') push('event: future\ndata: {{{\n\n: hello\n\nevent: state2\ndata\n\n');
      if (action === 'ping') push('event: ping\ndata: 1\n\n');
      if (action === 'background') w.phase.set('background');
      if (action === 'active') w.phase.set('active');
      if (action === 'sleep') w.clock.jump(r.pick([3000, 60_000, 3_600_000]));
      if (action === 'wait') await w.clock.advance(r.pick([500, 5000, 46_000]));
      if (action === 'down') {
        model.down = true;
        for (const stream of to) stream.fail();
      }
      if (action === 'up') model.down = false;
      if (action === 'stop') {
        connection.stop();
        connection.start();
      }
      if (action === 'retry') connection.retry();
      await settle(20);
      tainted = action === 'lost' || (tainted && ['sleep', 'junk', 'up', 'background', 'lost'].includes(action));
      const where = `seed ${seed} after ${steps.join(',')}`;
      expect(live().length, `${where}: open streams`).toBeLessThanOrEqual(1);
      if (connection.link() === 'live') {
        expect(live().length, `${where}: live without a stream`).toBe(1);
        if (!tainted) {
          push(change(), live());
          await settle(20);
          if (connection.link() === 'live') expect(shown(connection.state()), where).toBe(wanted);
        }
      }
    }
    model.down = false;
    w.phase.set('background');
    await w.clock.advance(6000);
    expect(live().length, `seed ${seed}: stream open in the background`).toBe(0);
    expect(connection.link(), `seed ${seed}: live in the background`).not.toBe('live');
    w.phase.set('active');
    await w.clock.advance(1500);
    expect(connection.link(), `seed ${seed} after ${steps.join(',')}`).toBe('live');
    expect(shown(connection.state())).toBe(wanted);
    connection.stop();
    await settle();
    expect(w.clock.pending(), `seed ${seed}: timers left after stop`).toBe(0);
    expect(live().length).toBe(0);
  }
}, 30000);

test('a silent stream stops being live after 45 s, and an hour away never shows as live', async () => {
  const { model, handler } = board();
  const w = world(handler);
  const connection = createConnection(w.ports);
  const seen: string[] = [];
  connection.start();
  await settle();
  expect(connection.link()).toBe('live');
  model.down = true;
  await w.clock.advance(44_000);
  expect(connection.link()).toBe('live');
  await w.clock.advance(1500);
  expect(connection.link()).not.toBe('live');
  model.down = false;
  await w.clock.advance(11_000);
  expect(connection.link()).toBe('live');
  w.phase.set('background');
  w.clock.jump(3_600_000);
  model.down = true;
  connection.subscribe(() => seen.push(connection.link()));
  w.phase.set('active');
  expect(connection.link()).toBe('stale');
  await settle();
  expect(seen).not.toContain('live');
  expect(connection.savedAt()).not.toBeNull();
});

test('after a kill at any cache write the next start shows old data as stale, never throws', async () => {
  for (let kill = 1; kill <= 6; kill++) {
    const { model, handler, live } = board();
    const w = world(handler);
    const connection = createConnection(w.ports);
    let disk = w.kv.copy();
    w.kv.beforeWrite = (n) => {
      if (n === kill) disk = w.kv.copy();
    };
    connection.start();
    await settle();
    for (let i = 0; i < 5; i++) {
      live()[0]!.event('patch', { from: model.seq, to: ++model.seq, ops: [[['runtime', 'ts'], i]] });
      await settle();
      await w.clock.advance(31_000);
    }
    model.down = true;
    const again = world(handler, { kv: disk });
    const next = createConnection(again.ports);
    next.start();
    await settle();
    expect(['connecting', 'stale']).toContain(next.link());
    if (next.state()) expect(next.savedAt()).toBeLessThanOrEqual(w.clock.now());
    connection.stop();
    next.stop();
  }
  for (const broken of ['', '{', 'null', '5', '[]', '{"url":"https://dash.example","at":1,"value":null}', '{"url":"https://dash.example","at":1,"value":{"runtime":{"sessions":5}}}']) {
    const { model, handler } = board();
    model.down = true;
    const w = world(handler);
    for (const key of ['cache.state', 'cache.chats', 'cache.chat.one']) w.kv.data.set(key, broken);
    const connection = createConnection(w.ports);
    connection.start();
    await settle();
    expect(connection.sessions(), broken).toEqual([]);
    connection.stop();
  }
});

test('401 with pair stops everything, 401 without it does not unpair, other codes keep trying', async () => {
  for (const [status, body, link] of [[401, { pair: true }, 'unpaired'], [401, {}, 'other'], [500, { pair: true }, 'other'], [503, {}, 'other']] as const) {
    const w = world((_, path) => (path === '/api/version' ? { json: { v: '1' } } : { status, json: body }));
    const connection = createConnection(w.ports);
    connection.start();
    await w.clock.advance(60_000);
    if (link === 'unpaired') {
      expect(connection.link()).toBe('unpaired');
      expect(w.net.calls.length).toBeLessThan(3);
    } else {
      expect(connection.link()).not.toBe('unpaired');
      expect(w.net.calls.length).toBeGreaterThan(6);
    }
    expect(w.secrets.value).toEqual(SERVER);
    connection.stop();
  }
});

test('the token is only in the Authorization header: not in an address, a stored value, a log or an error', async () => {
  const logs = watchLogs();
  const seen: unknown[] = [];
  try {
    for (const mode of ['ok', 'throws', 'junk', 'late', 'store'] as const) {
      const secrets = new Secrets(null);
      if (mode === 'store') secrets.write = async () => Promise.reject(new Error(`cannot store ${TOKEN}`));
      const w = world((_, path) => {
        if (path === '/api/version') return { json: { v: '1' } };
        if (mode === 'throws') throw new Error(`failed with Bearer ${TOKEN}`);
        if (mode === 'late') return new Promise(() => {});
        if (path === '/api/pair') return mode === 'junk' ? { text: `{"token":"${TOKEN}"` } : { json: { ok: true, id: 'd', token: TOKEN } };
        return { status: 500, text: TOKEN };
      }, { secrets });
      const result = pair(w.ports, 'https://dash.example', '123456', 'Phone').catch((error) => error);
      await settle();
      await w.clock.advance(20_000);
      const answer = await result;
      if (!('token' in answer)) seen.push(String(answer), JSON.stringify(answer), answer.stack ?? '');
      const connection = createConnection(w.ports);
      connection.start();
      await w.clock.advance(20_000);
      connection.stop();
      seen.push(w.kv.dump(), ...w.net.calls.map((call) => call.url), ...w.net.calls.map((call) => JSON.stringify(call.body)));
      for (const call of w.net.calls) {
        const names = Object.keys(call.headers).map((name) => name.toLowerCase());
        expect(names).not.toContain('cookie');
        expect(names).not.toContain('origin');
      }
    }
  } finally {
    logs.restore();
  }
  expect([...seen, ...logs.lines].join('\n')).not.toContain(TOKEN);
});

test('pairing refuses addresses that could send the code or token somewhere else', async () => {
  for (const address of ['', '   ', 'javascript:alert(1)', 'file:///etc/passwd', 'https://user:pass@dash.example', 'https://', 'ftp://dash.example']) {
    const w = world(() => ({ json: { v: '1', ok: true, id: 'd', token: TOKEN } }));
    expect(await pair(w.ports, address, '123456', 'Phone'), address).toHaveProperty('error');
    expect(w.net.calls.length, address).toBe(0);
  }
  const w = world((_, path) => ({ json: path === '/api/pair' ? { ok: true, id: 'd', token: TOKEN } : { v: '1' } }));
  const server = await pair(w.ports, ' dash.example/some/page?x=1#y ', ' 123456 ', 'Phone');
  expect(server).toMatchObject({ url: 'https://dash.example', token: TOKEN });
  expect(w.net.posts('/api/pair')).toHaveLength(1);
});
