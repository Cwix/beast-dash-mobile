import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { spawn, type ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { createApi, type Api, type Reply } from '../src/core/api';
import type { HttpResponse, Ports } from '../src/core/contract';
import { answersMessage } from '../src/core/plans';

const TOKEN = 'fixture-token-'.padEnd(43, '0');
const ASK = 'claude-atlas-api', PLAN = 'claude-atlas-api-2', QUESTION = 'claude-chat-260105-0915', LONG = 'claude-atlas-shop', HUGE = 'claude-tide-table', CLEARED = 'claude-chat-260106-1120', IDLE = 'claude-northwind-app-2';

const ports: Pick<Ports, 'http' | 'after'> = {
  async http({ url, ...init }) {
    const response = await fetch(url, init);
    return {
      status: response.status,
      headers: Object.fromEntries(response.headers),
      text: () => response.text(),
      stream: () => response.body as unknown as AsyncIterable<Uint8Array>,
    };
  },
  after(ms, fn) {
    const timer = setTimeout(fn, ms);
    return () => clearTimeout(timer);
  },
};

let server: ChildProcess, url: string, api: Api;

const start = async () => {
  server = spawn('node', [join(import.meta.dir, '../tools/fixtures.js'), '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
  url = await new Promise<string>(done => server.stdout!.once('data', line => done(String(line).trim())));
  api = createApi(ports, { url, token: TOKEN });
};
const flip = async (path: string) => (await fetch(`${url}/_${path}`)).json() as Promise<any>;
const posts = async () => (await flip('posts')).posts as { path: string; body: any }[];
const sleep = (ms: number) => new Promise(done => setTimeout(done, ms));

function good<T>(reply: Reply<T>): T {
  if (!reply.ok) throw new Error(`${reply.status} ${reply.failure}: ${reply.error}`);
  return reply.data;
}
const bad = (reply: Reply<unknown>) => (reply.ok ? 'ok' : [reply.failure, reply.status]);

async function until<T>(read: () => Promise<T | false | undefined>): Promise<T> {
  for (let i = 0; i < 150; i++) {
    const value = await read();
    if (value) return value;
    await sleep(40);
  }
  throw new Error('It did not happen in time');
}

interface Stream {
  seen: { ev: string; data: any }[];
  wait(ev: string, fits?: (data: any) => boolean): Promise<any>;
  ended: Promise<void>;
  close(): void;
}

async function open(connect: (signal: AbortSignal) => Promise<HttpResponse>): Promise<Stream> {
  const abort = new AbortController();
  const response = await connect(abort.signal);
  expect(response.status).toBe(200);
  const seen: Stream['seen'] = [];
  const ended = (async () => {
    const decoder = new TextDecoder();
    let rest = '';
    try {
      for await (const bytes of response.stream()) {
        const parts = (rest + decoder.decode(bytes, { stream: true })).split('\n\n');
        rest = parts.pop()!;
        for (const part of parts) {
          const [, ev, data] = /^event: (.+)\ndata: (.*)$/s.exec(part) ?? [];
          if (ev) seen.push({ ev, data: JSON.parse(data!) });
        }
      }
    } catch {
      return;
    }
  })();
  return {
    seen,
    ended,
    wait: (ev, fits = () => true) => until(async () => seen.find(x => x.ev === ev && fits(x.data))).then(x => x.data),
    close: () => abort.abort(),
  };
}

afterAll(() => {
  server?.kill();
});

describe('fixture server', () => {
  beforeEach(async () => {
    server?.kill();
    await start();
  });

  test('version and pairing are open, everything else needs a token', async () => {
    const stranger = createApi(ports, { url, token: '' });
    expect(good(await stranger.version())).toEqual({ v: 'fixtures', deviceCache: false, api: 1, apiMin: 1 });
    expect(good(await stranger.pairMode())).toEqual({ mode: 'on', paired: false });
    expect(bad(await stranger.state())).toEqual(['unpaired', 401]);
    expect(bad(await stranger.send(IDLE, 'hello'))).toEqual(['unpaired', 401]);
    expect((await stranger.events(new AbortController().signal)).status).toBe(401);
    expect((await fetch(stranger.imageUrl('/home/demo/Downloads/spring-cover.png'))).status).toBe(401);
    expect(good(await api.pairMode())).toEqual({ mode: 'on', paired: true });
    expect(await posts()).toEqual([]);
  });

  test('a good code gives a working token, the others are refused', async () => {
    const stranger = createApi(ports, { url, token: '' });
    const { id, token } = good(await stranger.pair('beast-234', 'Phone'));
    expect(id).toMatch(/^[0-9a-f]{16}$/);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    good(await createApi(ports, { url, token }).state());
    expect(bad(await stranger.pair('EXPD2345', 'Phone'))).toEqual(['refused', 400]);
    expect(bad(await stranger.pair('FULL2345', 'Phone'))).toEqual(['refused', 409]);
    for (let i = 0; i < 29; i++) expect(bad(await stranger.pair('WRONG', 'Phone'))).toEqual(['refused', 400]);
    expect(bad(await stranger.pair('BEAST234', 'Phone'))).toEqual(['refused', 429]);
  });

  test('a phone can remove its own pairing, and its token stops working', async () => {
    const { id, token } = good(await api.pair('BEAST234', 'Phone'));
    const phone = createApi(ports, { url, token });
    good(await phone.pairRemove(id));
    expect(bad(await phone.state())).toEqual(['unpaired', 401]);
    good(await api.state());
  });

  test('a request from another origin is refused', async () => {
    const headers = { ...api.headers(), origin: 'https://other.example' };
    expect((await fetch(`${url}/api/state`, { headers })).status).toBe(403);
  });

  test('_unpair ends the streams and refuses the next request until a new pairing', async () => {
    const events = await open(api.events);
    await flip('unpair');
    await events.ended;
    expect(bad(await api.state())).toEqual(['unpaired', 401]);
    const { token } = good(await api.pair('BEAST234', 'Phone'));
    good(await createApi(ports, { url, token }).state());
  });

  test('_api changes and removes the api numbers', async () => {
    await flip('api?api=3&apiMin=2');
    expect(good(await api.version())).toMatchObject({ api: 3, apiMin: 2 });
    await flip('api?api=&apiMin=');
    expect(good(await api.version())).toEqual({ v: 'fixtures', deviceCache: false });
  });

  test('two projects have an icon behind the token, the others none', async () => {
    const icons = good(await api.state()).projects.flatMap(project => (project.icon ? [project.icon] : []));
    expect(icons).toEqual(['/api/icon/atlas--atlas-api?v=1', '/api/icon/atlas--atlas-shop?v=1']);
    const answers = await Promise.all(icons.map(icon => fetch(api.iconUrl(icon), { headers: api.headers() })));
    expect(answers.map(answer => answer.headers.get('content-type'))).toEqual(['image/png', 'image/svg+xml']);
    expect((await fetch(api.iconUrl(icons[0]!))).status).toBe(401);
    expect((await fetch(api.iconUrl('/api/icon/tide-table'), { headers: api.headers() })).status).toBe(404);
  });

  test('_hang leaves the streams open and silent, a new one works', async () => {
    const events = await open(api.events);
    await events.wait('state');
    await flip('hang');
    const before = events.seen.length;
    expect(await Promise.race([events.ended.then(() => 'ended'), sleep(2600).then(() => 'open')])).toBe('open');
    expect(events.seen.length).toBe(before);
    const second = await open(api.events);
    await second.wait('patch');
    await flip('hang?new=1');
    const silent = await open(api.events);
    await sleep(200);
    expect(silent.seen).toEqual([]);
    for (const stream of [events, second, silent]) stream.close();
  });

  test('_slow delays every answer', async () => {
    await flip('slow?ms=300');
    for (const ask of [() => api.state(), () => api.watching('phone-1', null, true)]) {
      const from = performance.now();
      expect((await ask()).ok).toBe(true);
      expect(performance.now() - from).toBeGreaterThan(280);
    }
  });

  test('a late answer is lost, not refused', async () => {
    await flip('slow?ms=400');
    const hasty = createApi({ http: ports.http, after: (_, fn) => ports.after(50, fn) }, { url, token: TOKEN });
    expect(bad(await hasty.send(IDLE, 'Go on.'))).toEqual(['lost', null]);
    expect(await posts()).toHaveLength(1);
  });

  test('a lost answer says why in plain words, not with the exception of the platform', async () => {
    const late = createApi({ http: () => new Promise(() => {}), after: (_, fn) => ports.after(1, fn) }, { url, token: TOKEN });
    expect(await late.state()).toEqual({ ok: false, failure: 'lost', status: null, error: 'The server did not answer in time' });
    const offline = createApi({ ...ports, http: () => Promise.reject(new Error('NetworkExceptionImpl: ERR_INTERNET_DISCONNECTED')) }, { url, token: TOKEN });
    expect(await offline.state()).toEqual({ ok: false, failure: 'lost', status: null, error: 'No connection to the server' });
  });

  test('_lost takes the message once and drops the connection', async () => {
    await flip('lost');
    good(await api.watching('phone-1', IDLE, true));
    expect(bad(await api.send(IDLE, 'Only once.'))).toEqual(['lost', null]);
    expect(await posts()).toEqual([{ path: '/api/send', body: { session: IDLE, text: 'Only once.' } }]);
    const { turns } = good(await api.transcript(IDLE));
    expect(turns!.filter(t => t.text === 'Only once.')).toHaveLength(1);
  });

  test('_lost?taken=0 loses the message as well', async () => {
    await flip('lost?taken=0');
    expect(bad(await api.send(IDLE, 'Never arrived.'))).toEqual(['lost', null]);
    expect(good(await api.transcript(IDLE)).turns!.some(t => t.text === 'Never arrived.')).toBe(false);
  });

  test('_fail refuses one write, and a runner that went quiet counts as lost', async () => {
    await flip('fail');
    expect(bad(await api.send(IDLE, 'One'))).toEqual(['refused', 500]);
    await flip('fail?status=500&error=runner%20did%20not%20answer');
    expect(bad(await api.send(IDLE, 'Two'))).toEqual(['lost', 500]);
    good(await api.send(IDLE, 'Three'));
    expect(await posts()).toHaveLength(3);
  });

  test('_drop ends the streams and _gap leaves out one patch', async () => {
    const events = await open(api.events);
    const { seq } = await events.wait('state');
    await flip('gap');
    const patch = await events.wait('patch');
    expect(patch.from).toBeGreaterThan(seq);
    await flip('drop');
    await events.ended;
  });

  test('a stream is gzipped when the client asks, and arrives at once', async () => {
    const response = await fetch(`${url}/api/events`, { headers: { ...api.headers(), 'accept-encoding': 'gzip' } });
    expect(response.headers.get('content-encoding')).toBe('gzip');
    const reader = response.body!.getReader();
    let text = '';
    while (!text.includes('event: stats')) text += new TextDecoder().decode((await reader.read()).value);
    expect(text).toStartWith(': hi\n\nevent: state\n');
    await reader.cancel();
  });

  test('the request in the state has no input, the live one has', async () => {
    const { runtime } = good(await api.state());
    for (const name of [ASK, PLAN, QUESTION]) {
      const { ask } = runtime.sessions.find(s => s.name === name)!.claude!;
      expect(ask).not.toHaveProperty('input');
      const live = await open(signal => api.live(name, signal));
      const { pending } = await live.wait('snapshot');
      expect(pending).toEqual([{ ...ask, input: expect.any(Object) }]);
      if (name === PLAN) expect(pending[0]).toMatchObject({ kind: 'question', tool: 'ExitPlanMode', input: { plan: expect.any(String) } });
      live.close();
    }
  });

  test('the settings list the logins and the folders that belong to them', async () => {
    const { settings, host } = good(await api.state());
    expect(settings.accounts!.map(a => [a.id, a.provider])).toEqual([['work', undefined], ['codex', 'codex']]);
    expect(host.accounts).toEqual(['personal', 'work', 'codex']);
    expect(settings.folderAccounts).toEqual([
      { path: '~/dev/northwind', account: 'work', accounts: ['work', 'personal'] },
      { path: '/home/demo/dev/tide-table', account: 'personal' },
    ]);
  });

  test('a request can be answered once', async () => {
    const live = await open(signal => api.live(ASK, signal));
    const { pending } = await live.wait('snapshot');
    good(await api.hlAnswer(ASK, pending[0].rid, 'allow'));
    expect(await live.wait('resolved')).toMatchObject({ rid: pending[0].rid });
    expect(bad(await api.hlAnswer(ASK, pending[0].rid, 'allow'))).toEqual(['already-answered', 409]);
    expect(bad(await api.answer(ASK, pending[0].at, 'allow'))).toEqual(['already-answered', 409]);
    expect(bad(await api.hlAnswer('nobody', 'x', 'allow'))).toEqual(['refused', 404]);
    live.close();
  });

  test('_ask replaces the open request in the stream, the state and the transcript', async () => {
    const live = await open(signal => api.live(ASK, signal));
    const [old] = (await live.wait('snapshot')).pending;
    const { rid, replaced } = await flip('ask');
    expect(replaced).toBe(old.rid);
    const { req } = await live.wait('pending');
    expect(req).toEqual({ rid, kind: 'permission', tool: 'Bash', what: expect.any(String), input: { command: expect.any(String), description: req.what }, at: expect.any(Number) });
    expect(live.seen.slice(1).map(x => x.ev)).toEqual(['resolved', 'tool-done', 'tool', 'pending']);
    expect(live.seen[1]!.data.rid).toBe(old.rid);
    const { input, ...shown } = req;
    const { claude } = good(await api.state()).runtime.sessions.find(s => s.name === ASK)!;
    expect(claude).toMatchObject({ state: 'permission', since: req.at, ask: shown });
    expect(claude!.ask).not.toHaveProperty('input');
    expect(good(await api.transcript(ASK)).turns!.at(-1)!.steps!.at(-1)).toMatchObject({ done: false, cmd: input.command });
    expect(bad(await api.hlAnswer(ASK, old.rid, 'allow'))).toEqual(['already-answered', 409]);
    expect(bad(await api.answer(ASK, old.at, 'allow'))).toEqual(['already-answered', 409]);
    expect((await flip('ask')).replaced).toBe(rid);
    good(await api.hlAnswer(ASK, 'req-new-2', 'allow'));
    expect(await flip('ask')).toMatchObject({ ok: false });
    live.close();
  });

  test('_gone leaves the stream open, refuses writes, and a new snapshot brings the chat back', async () => {
    const live = await open(signal => api.live(ASK, signal));
    const [ask] = (await live.wait('snapshot')).pending;
    await flip('gone');
    expect(await live.wait('gone')).toEqual({ ev: 'gone' });
    const info = async () => good(await api.state()).runtime.sessions.find(s => s.name === ASK)!.claude!;
    expect(await info()).toMatchObject({ ask: null, live: { stale: true } });
    const second = await open(signal => api.live(ASK, signal));
    expect((await second.wait('snapshot')).stale).toBe(true);
    expect(bad(await api.hlAnswer(ASK, ask.rid, 'allow'))).toEqual(['refused', 409]);
    expect(bad(await api.send(ASK, 'Hello'))).toEqual(['refused', 400]);
    expect(bad(await api.stop(ASK))).toEqual(['refused', 400]);
    await flip('gone?back=1');
    const back = await until(async () => live.seen.filter(x => x.ev === 'snapshot')[1]);
    expect(back.data.pending).toEqual([ask]);
    expect(back.data).not.toHaveProperty('stale');
    expect(await info()).toMatchObject({ ask: { rid: ask.rid }, live: { stale: false } });
    good(await api.hlAnswer(ASK, ask.rid, 'allow'));
    for (const stream of [live, second]) stream.close();
  });

  test('_gone during an answer goes silent and comes back with what was written meanwhile', async () => {
    const live = await open(signal => api.live(IDLE, signal));
    good(await api.send(IDLE, 'Go on.'));
    await live.wait('delta');
    await flip(`gone?session=${IDLE}`);
    await live.wait('gone');
    const count = live.seen.length;
    await sleep(200);
    expect(live.seen).toHaveLength(count);
    await flip(`gone?session=${IDLE}&back=1`);
    const back = await until(async () => live.seen.filter(x => x.ev === 'snapshot')[1]);
    const written = live.seen.slice(0, count).filter(x => x.ev === 'delta').map(x => x.data.text).join('');
    expect(back.data.turn.text.length).toBeGreaterThan(written.length);
    live.close();
  });

  test('the measurements come after the state and move', async () => {
    const events = await open(api.events);
    const first = await events.wait('stats');
    expect(events.seen.slice(0, 3).map(x => x.ev)).toEqual(['state', 'history', 'stats']);
    const history = events.seen[1]!.data;
    for (const points of Object.values(history)) expect(points).toHaveLength(180);
    expect(new Set(history.cpu).size).toBeGreaterThan(10);
    expect(first.gpu.memTotal).toBeGreaterThan(1024 ** 3);
    expect((await events.wait('stats', ({ ts }) => ts > first.ts)).cpu).not.toEqual(first.cpu);
    events.close();
  });

  test('a plan is answered on the server or through its chat', async () => {
    const RUNNING = 'northwind-app/offline-orders', WAITING = 'atlas-api/webhooks';
    const events = await open(api.events);
    const { plans } = good(await api.plans());
    expect(plans.map(p => [p.id, p.waiting.map(q => q.id), p.finished]).sort()).toEqual([[WAITING, ['q1', 'q2'], false], [RUNNING, ['q1'], false], ['tide-table/print-view', [], true]]);
    for (const { id, total } of plans) expect(good(await api.plan(id)).phases.flatMap(phase => phase.tasks)).toHaveLength(total);
    expect(bad(await api.plan('atlas-api/nothing'))).toEqual(['refused', 404]);

    good(await api.planAnswer(WAITING, 'q1', 'Twice.'));
    await events.wait('plan', ({ id }) => id === WAITING);
    expect(good(await api.plan(WAITING)).waiting.map(q => q.id)).toEqual(['q2']);
    expect(bad(await api.planAnswer(WAITING, 'q1', 'Twice.'))).toEqual(['refused', 409]);

    const plan = good(await api.plan(RUNNING));
    expect(plan.sessions).toEqual([IDLE]);
    good(await api.send(IDLE, answersMessage(plan.topic!, [{ question: plan.waiting[0]!, text: 'Yes.' }], 'And one more thing')));
    await events.wait('plan', ({ id }) => id === RUNNING);
    expect(good(await api.plan(RUNNING)).waiting).toEqual([]);
    events.close();
  });

  test('a side chat answers live, stays out of the list and ends with stop', async () => {
    const before = good(await api.state()).runtime.sessions.length;
    const { name } = good(await api.sideOpen(IDLE));
    expect(good(await api.sideOpen(IDLE))).toMatchObject({ name, existed: true });
    expect(bad(await api.sideOpen('claude-missing'))).toEqual(['refused', 404]);
    const side = await until(async () => good(await api.state()).runtime.sides?.[IDLE]);
    expect(side.name).toBe(name);
    expect(good(await api.state()).runtime.sessions).toHaveLength(before);
    const live = await open(signal => api.live(name, signal));
    good(await api.send(name, 'What is this about?'));
    await live.wait('delta');
    await live.wait('result');
    const turns = good(await api.transcript(name, { n: 200 })).turns!;
    expect(turns.some(turn => turn.ts! < side.at)).toBe(true);
    expect(turns.filter(turn => turn.ts! >= side.at).map(turn => turn.role)).toEqual(['user', 'assistant']);

    expect((await fetch(`${url}/api/stop`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify({ session: name }) })).status).toBe(200);
    await live.ended;
    expect(live.seen.at(-1)).toEqual({ ev: 'gone', data: { ev: 'gone', forgotten: true } });
    expect(good(await api.state()).runtime.sides?.[IDLE]).toBeUndefined();
    const again = good(await api.sideOpen(IDLE));
    expect(again.name).not.toBe(name);
  });

  test('_gone?forgotten=1 ends the stream and removes the chat', async () => {
    const events = await open(api.events);
    await events.wait('state');
    const live = await open(signal => api.live(IDLE, signal));
    await live.wait('snapshot');
    await flip(`gone?session=${IDLE}&forgotten=1`);
    await live.ended;
    expect(live.seen.at(-1)).toEqual({ ev: 'gone', data: { ev: 'gone', forgotten: true } });
    await events.wait('patch', ({ ops }) => JSON.stringify(ops).includes('sessions'));
    expect(good(await api.state()).runtime.sessions.some(s => s.name === IDLE)).toBe(false);
    expect((await api.live(IDLE, new AbortController().signal)).status).toBe(404);
    expect(await flip(`gone?session=${IDLE}`)).toMatchObject({ ok: false });
    events.close();
  });

  test('stop ends the answer, denies the request and drops the queued message', async () => {
    const live = await open(signal => api.live(ASK, signal));
    await live.wait('snapshot');
    const { job } = good(await api.schedule(ASK, ['Later']));
    expect(job).toMatchObject({ session: ASK, state: 'waiting', whenFree: true });
    good(await api.stop(ASK));
    expect(await live.wait('result')).toMatchObject({ interrupted: true });
    expect(live.seen.map(x => x.ev)).toContain('resolved');
    const { claude } = good(await api.state());
    expect(claude.schedule!.some(j => j.id === job!.id)).toBe(false);
    expect(good(await api.transcript(ASK)).turns!.at(-1)).toMatchObject({ role: 'event', status: 'interrupted' });
    live.close();
  });

  test('stop in the middle of an answer keeps what was written', async () => {
    const live = await open(signal => api.live(IDLE, signal));
    good(await api.send(IDLE, 'Go on.'));
    await live.wait('delta');
    good(await api.stop(IDLE));
    const turns = good(await api.transcript(IDLE)).turns!;
    expect(turns.slice(-3).map(t => t.role)).toEqual(['user', 'assistant', 'event']);
    expect(turns.at(-2)!.stopped).toBeGreaterThan(0);
    live.close();
  });

  test('a queued message can be sent now or removed', async () => {
    const add = async (text: string) => good(await api.schedule(ASK, [text])).job!.id;
    const [first, second] = [await add('First'), await add('Second')];
    good(await api.scheduleRemove(first));
    good(await api.scheduleRemove(first));
    good(await api.scheduleNow(second));
    expect(bad(await api.scheduleNow(second))).toEqual(['refused', 404]);
    const live = await open(signal => api.live(ASK, signal));
    expect((await live.wait('snapshot')).inbox).toMatchObject([{ text: 'Second' }]);
    live.close();
  });

  test('chat-new makes a chat that answers', async () => {
    const chat = good(await api.chatNew({ target: { kind: 'project', id: 'tide-table' }, text: 'Hello' }));
    expect(chat).toMatchObject({ ok: true, sent: true, cwd: '/home/demo/dev/tide-table', account: 'personal' });
    expect(good(await api.state()).runtime.sessions.map(s => s.name)).toContain(chat.name);
    expect(good(await api.transcript(chat.name)).turns).toMatchObject([{ role: 'user', text: 'Hello' }]);
    const empty = good(await api.chatNew({ target: { kind: 'root' }, empty: true }));
    expect(empty.empty).toBe(true);
    expect(good(await api.transcript(empty.name))).toMatchObject({ empty: true, past: false });
    expect(bad(await api.chatNew({ target: { kind: 'project', id: 'nothing' }, text: 'Hello' }))).toEqual(['refused', 400]);
    expect(bad(await api.chatNew({ target: { kind: 'root' }, text: ' ' }))).toEqual(['refused', 400]);
  });

  test('an upload can be read back, and the same name twice makes two files', async () => {
    const bytes = new Uint8Array([137, 80, 78, 71, 0, 255]);
    const file = { ext: 'png', name: 'my photo.png', session: IDLE };
    const first = good(await api.pasteImage(bytes.buffer, file));
    const second = good(await api.pasteImage(bytes.buffer, file));
    expect(first.size).toBe(6);
    expect(second.path).toEndWith('/my photo-2.png');
    const { id, rel } = good(await api.locate(first.path));
    for (const address of [api.fileUrl(id, rel), api.imageUrl(second.path)]) {
      const response = await fetch(address, { headers: api.headers() });
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
    }
    expect((await fetch(api.fileUrl('_downloads', 'none.png'), { headers: api.headers() })).status).toBe(404);
  });

  test('a video comes in the parts a player asks for', async () => {
    const { id, rel, size } = good(await api.locate('/home/demo/Downloads/spring-teaser.mp4'));
    const part = await fetch(api.fileUrl(id, rel), { headers: { ...api.headers(), range: 'bytes=4-7' } });
    expect([part.status, part.headers.get('content-type'), part.headers.get('content-range')]).toEqual([206, 'video/mp4', `bytes 4-7/${size}`]);
    expect(await part.text()).toBe('ftyp');
  });

  test('locate-file serves the picture of the chat and tells where a file is', async () => {
    const response = await fetch(api.imageUrl('/home/demo/Downloads/spring-cover.png'), { headers: api.headers() });
    expect([response.status, response.headers.get('content-type')]).toEqual([200, 'image/png']);
    const at = async (p: string) => {
      const answer = await fetch(`${url}/api/locate-file?p=${encodeURIComponent(p)}`, { headers: api.headers() });
      return [answer.status, await answer.json()];
    };
    expect(await at('/home/demo/dev/tide-table/app.py')).toMatchObject([200, { id: 'tide-table', rel: 'app.py' }]);
    expect(await at('app.py')).toMatchObject([400, {}]);
    expect(await at('/somewhere/else.py')).toMatchObject([404, {}]);
  });

  test('voice warms up and writes down what was said', async () => {
    expect(good(await api.voice()).loaded).toBe(false);
    expect(good(await api.warmVoice()).starting).toBe(true);
    await until(async () => good(await api.voice()).loaded);
    expect(good(await api.transcribe(new ArrayBuffer(8), { lang: 'en' }))).toMatchObject({ text: expect.any(String), lang: 'en' });
  });

  test('push subscriptions are checked', async () => {
    const { key } = good(await api.pushKey());
    const raw = Buffer.from(key, 'base64url');
    expect([raw.length, raw[0]]).toEqual([65, 4]);
    const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/demo', keys: { p256dh: 'demo', auth: 'demo' } };
    expect(good(await api.pushSubscribe(subscription, 'Phone')).count).toBe(1);
    expect(bad(await api.pushSubscribe({ ...subscription, endpoint: '' }, 'Phone'))).toEqual(['refused', 400]);
    const ios = { token: 'ab'.repeat(32), key: Buffer.alloc(32).toString('base64'), env: 'sandbox' as const, label: 'Phone' };
    expect(good(await api.pushIosSubscribe(ios)).count).toBe(1);
    expect(bad(await api.pushIosSubscribe({ ...ios, token: 'short' }))).toEqual(['refused', 400]);
    good(await api.pushUnsubscribe(subscription.endpoint));
    good(await api.pushIosUnsubscribe(ios.token));
    expect(good(await api.pushKey()).subs).toBe(0);
  });

  test('watching and claude-seen are kept out of the list of writes', async () => {
    good(await api.watching('phone-1', IDLE, true));
    expect(bad(await api.watching('x', IDLE, true))).toEqual(['refused', 400]);
    expect(good(await api.claudeSeen(IDLE)).seenAt).toBeGreaterThan(0);
    expect(await posts()).toEqual([]);
    expect((await flip('posts?all=1')).posts).toHaveLength(3);
  });

  test('the same transcript is not sent twice', async () => {
    const page = good(await api.transcript(LONG, { n: 40 }));
    expect(page.turns).toHaveLength(40);
    expect(good(await api.transcript(LONG, { n: 40, ver: page.ver }))).toEqual({ same: true });
    const [step] = good(await api.transcript(HUGE)).turns!.at(-1)!.steps!;
    expect(step!.k === 'text' && step!.text.length).toBe(200 * 1024);
  });

  test('older pages reach the conversation before a clear, and only the file tells them apart', async () => {
    const page = good(await api.transcript(LONG, { n: 200 }));
    const sidOf = (file: string) => file.split('/').at(-1)!.replace('.jsonl', '');
    const from = { sid: page.sessionId!, before: page.turns![0]!.id, ts: page.turns![0]!.ts };
    const same = good(await api.past(LONG, { ...from, n: 200 }));
    expect([same.file, same.more]).toEqual([page.file!, true]);
    const files = new Set<string>();
    let at = from, more = true, count = page.turns!.length;
    while (more) {
      const part = good(await api.past(LONG, { ...at, n: 200 }));
      for (const turn of part.turns) expect(turn).not.toHaveProperty('newConversation');
      files.add(part.file!);
      count += part.turns.length;
      at = { sid: sidOf(part.file!), before: part.turns[0]!.id, ts: part.turns[0]!.ts };
      more = part.more;
    }
    expect([count, files.size]).toEqual([2000, 2]);
  });

  test('a chat right after a clear is empty and has a past', async () => {
    const page = good(await api.transcript(CLEARED));
    expect(page).toMatchObject({ empty: true, turns: [], past: true });
    const before = good(await api.past(CLEARED, { sid: page.sessionId!, before: '' }));
    expect(before.turns).toHaveLength(2);
    expect(before.file).not.toBe(page.file);
  });
});

const real = process.env.BEAST_REAL ?? '';
const kindOf = (value: unknown) => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value);

function differences(fixture: unknown, actual: unknown, path = ''): string[] {
  const [a, b] = [kindOf(fixture), kindOf(actual)];
  if (a === 'null' || b === 'null') return [];
  if (a !== b) return [`${path}: ${a} in the fixture, ${b} on the server`];
  if (a === 'array') return (fixture as unknown[]).length && (actual as unknown[]).length ? differences((fixture as unknown[])[0], (actual as unknown[])[0], `${path}[]`) : [];
  if (a !== 'object') return [];
  const [left, right] = [fixture as Record<string, unknown>, actual as Record<string, unknown>];
  return Object.keys(left).flatMap(key => (key in right ? differences(left[key], right[key], `${path}.${key}`) : [`${path}.${key}: not on the server`]));
}

describe.skipIf(!real)('a real server has every field of the fixtures', () => {
  let live: Api;
  const session = process.env.BEAST_REAL_SESSION ?? '';

  beforeAll(async () => {
    server?.kill();
    await start();
  });

  test('pair', async () => {
    const stranger = createApi(ports, { url: real, token: '' });
    expect(bad(await stranger.state())).toEqual(['unpaired', 401]);
    expect(bad(await stranger.pair('EXPD2345', 'Compare'))).toEqual(['refused', 400]);
    const ours = good(await api.pair('BEAST234', 'Compare')), theirs = good(await stranger.pair(process.env.BEAST_REAL_CODE ?? '', 'Compare'));
    expect(differences(ours, theirs)).toEqual([]);
    expect([theirs.id.length, theirs.token.length]).toEqual([ours.id.length, ours.token.length]);
    live = createApi(ports, { url: real, token: theirs.token });
    expect(differences(good(await api.pairMode()), good(await live.pairMode()))).toEqual([]);
  });

  test('version', async () => {
    const { api: _, apiMin: __, ...ours } = good(await api.version());
    expect(differences(ours, good(await live.version()))).toEqual([]);
  });

  test('state', async () => {
    const ours = good(await api.state()), theirs = good(await live.state());
    const chat = (state: typeof ours, name: string) => state.runtime.sessions.find(s => s.name === name)?.claude;
    const { runtime: a, projects: p, stats: _, claude: c, secrets: __, problems: ___, ...rest } = ours;
    expect(differences(rest, theirs)).toEqual([]);
    expect(differences({ schedule: c.schedule }, theirs.claude)).toEqual([]);
    expect(differences({ ...a, sessions: [] }, theirs.runtime)).toEqual([]);
    expect(theirs.projects.length).toBeGreaterThan(0);
    expect(differences(p[0], theirs.projects[0])).toEqual([]);
    expect(chat(theirs, session)).toBeDefined();
    const onlyWithRunner = ['wantVersion', 'inbox', 'interrupted'].map(key => `.${key}: not on the server`);
    expect(differences(chat(ours, IDLE), chat(theirs, session)).filter(line => !onlyWithRunner.includes(line))).toEqual([]);
  });

  test('transcript', async () => {
    const ours = good(await api.transcript(ASK)), theirs = good(await live.transcript(session));
    const { turns: a, ...page } = ours, { turns: b, ...real } = theirs;
    expect(differences(page, real)).toEqual([]);
    for (const role of ['user', 'assistant']) {
      const [left, right] = [a!.find(t => t.role === role)!, b!.find(t => t.role === role)!];
      expect(differences({ ...left, steps: [] }, { steps: [], ...right })).toEqual([]);
      for (const step of left.steps ?? []) {
        const match = right.steps!.find(s => s.k === step.k && (s.k === 'text' || (step.k === 'tool' && s.name === step.name)));
        expect(match).toBeDefined();
        expect(differences(step, match)).toEqual([]);
      }
    }
    expect(good(await live.transcript(session, { ver: theirs.ver }))).toEqual({ same: true });
    expect(good(await live.past(session, { sid: theirs.sessionId!, before: '' })).turns.length).toBeGreaterThan(0);
  });
});
