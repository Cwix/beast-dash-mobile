import { describe, expect, test } from 'bun:test';
import { createDecipheriv, createECDH, hkdfSync } from 'node:crypto';
import type { Phase } from '../src/core/contract';
import { REGISTER_MS, RETRY_MS, chatOf, createPush, parsePush, type NativePush, type PushStatus } from '../src/core/push';

const DEVICE = {
  private: 'BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc',
  auth: 'AAECAwQFBgcICQoLDA0ODw',
};

const VECTORS = {
  permission: {
    json: '{"title":"demo-app · needs permission","body":"Run: npm test — ok? 🔔","kind":"permission","url":"/?term=claude-demo-app","tag":"claude-demo-app","session":"claude-demo-app","since":1766300000000}',
    body: 'cwHpnbK492OLBzkXkN4TJwAAEABBBHSKPZLuLEvoj1ZmXoSbgbo62I8I_uXF9eY8iCa1gO_EnrTS5HHcSUq-u-LVL_IhRQ0mI22DhBNXznWydxn6JZj3zPtWfumOOodfwnJBugRcLDqFajzM8XPkNiuZFMbXldB5jzlQffy77M2Xic_QQGCKxuS3v7a3F_nZjz_QsF0tiqKWlBVo2QFNdqPcUxnu6d90x3d7qycsrfLLxI0NCAOJLP7HXRU4Up3CDb-DJ6Q_kn4jGRoEr5atkGPfQgR4wZtXqMdpKUCD0E-WcH_u3P9nQwXBhMbgC2vvU-dOkG7TuRVoksp8FBp8vqwolasnxq7lAOQNJx3BW_UJth3TCL7UwjFcB-jzLPW_fEJijpp05Gvr1i8JAaO_vg',
  },
  question: {
    json: '{"title":"demo-app · asks you","body":"Which database?","kind":"question","url":"/?term=claude-demo-app","tag":"claude-demo-app","session":"claude-demo-app","since":1766300000001,"ask":{"rid":"r1","question":"Which \\"database\\"?","options":["Postgres","SQLite"]}}',
    body: 'JuxW3YTGORGouXws4p0InAAAEABBBLAs8i4CzrN3zrnlKcb-LnuzGnD7kJS733S2muZGOc5FDDmW26DDHUZsZnovVlaJdmPEE2AVvEmNzQyeWdm1PkGLIiwFDVOTreaH7up9b4LE6Zm3xfb0PkOcf2idOUBp-Cfo-yFC_WMsV9HDwhrTlf_gtonyInjisLtZ3oBPBe-rQZ6jd-6in3m53exZ_XoyPk9upqK6W8pRmyUX1Kigiqr9ZSominOAfHb1mVgJVAnRSDrx-wjOOxyugVUEKPv6qMCMDK1gyyF8AD-Z3XJBnMih_ek9Z4c5C0yLwEk-X5Xq3AOKELs5CGP8pY2yblpM69GMsxvb8lBlOaUs4H8Fu_7-Quw0R_h8Jycd4Jj0sKzdKFhmSEC6NbP7kz-iUB8UtAu2yoxkr7wpxIoMp-Qx7-JEVRKVxm0m31drkT-lPjnxP0BcEGMBYJWOOCWIZ7PIOT9IYocOLq8cLg',
  },
  done: {
    json: '{"title":"demo-app · done","body":"Finished","kind":"done","url":"/?term=claude-demo-app","tag":"claude-demo-app","session":"claude-demo-app","since":1766300000002}',
    body: 'El1PVIB1xKkVf7rE6jAAYgAAEABBBOH96foREmk3koFOddb2cC3mLwJINezRUxUREuIs1G8xBTa6pTBNzFhTQshdm1rD3FhRbNMA70g-zIFeSs8X84sDjmvrJ2q7dqka4a38Aj6AJX1oTDY7SNs2zpvLEctF0vzHdcr6si2ed59F2wKohLGnRxJInePDtC_hHhTF80R-dULRoUCGOTZvj1_exlk2vj5eByjZQx1sDPOx_QxLuUl6xDpRepsWseUG4EkW-ZafcgPPLHtfo8RPW9upKXaQUJ_ioQdHHDf0_ogNVhXNWO9_zf7odqlBSA6nkJRaPVojcXms7NoJxsuxV3wNbgtL6ZjjmS6ZfQ',
  },
  test: {
    json: '{"title":"Beast Code","body":"Test","url":"/","tag":"test"}',
    body: '_scG-ROcsRpZCKHMt6fL4AAAEABBBB3tcWRMEw-g54M7_ZckZlkMw_vd-lPLmBlpia7U3BQ-DiZ5fvf5Fk7iFk5-xuoK93gpjb7vc8O3ntW12gNYAFtTkSpr45BcnF825-Zup8asZ6pSZkfAxVH22gxDemOb9uBdQB0dAB6MM3Rn5MxiNoueOANwS137l6ooCa0ObrpmaCFEPucoMP2eISRl',
  },
};

function unseal(sealed: string): string {
  const body = Buffer.from(sealed, 'base64url');
  const salt = body.subarray(0, 16);
  const keyEnd = 21 + body.readUInt8(20);
  const serverKey = body.subarray(21, keyEnd);
  const device = createECDH('prime256v1');
  device.setPrivateKey(Buffer.from(DEVICE.private, 'base64url'));
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), device.getPublicKey(), serverKey]);
  const secret = Buffer.from(hkdfSync('sha256', device.computeSecret(serverKey), Buffer.from(DEVICE.auth, 'base64url'), info, 32));
  const key = Buffer.from(hkdfSync('sha256', secret, salt, 'Content-Encoding: aes128gcm\0', 16));
  const nonce = Buffer.from(hkdfSync('sha256', secret, salt, 'Content-Encoding: nonce\0', 12));
  const opened = createDecipheriv('aes-128-gcm', key, nonce);
  opened.setAuthTag(body.subarray(-16));
  const record = Buffer.concat([opened.update(body.subarray(keyEnd, -16)), opened.final()]);
  expect(record.at(-1)).toBe(2);
  return record.subarray(0, -1).toString('utf8');
}

const settle = () => new Promise<void>(resolve => setImmediate(resolve));
const pushTo = (session: string) => JSON.stringify({ title: 't', body: 'b', url: `/?term=${session}`, session, kind: 'done', since: 1 });

function rig(saved: Record<string, string> = {}) {
  const calls: string[] = [];
  const asks: number[] = [];
  const opened: (string | null)[] = [];
  const kv = new Map(Object.entries(saved));
  const phaseListeners = new Set<(phase: Phase) => void>();
  const nativeListeners = new Set<() => void>();
  const world = { now: 1000, phase: 'active' as Phase, pending: undefined as string | undefined, status: { state: 'on', message: '' } as PushStatus };
  const native: NativePush = {
    async register(ask) {
      calls.push('register');
      if (ask) asks.push(world.now);
      return world.status;
    },
    async unregister() {
      calls.push('unregister');
      return { state: 'off', message: '' };
    },
    takeOpened() {
      const { pending } = world;
      world.pending = undefined;
      return pending;
    },
    onOpened(fn) {
      nativeListeners.add(fn);
      return () => nativeListeners.delete(fn);
    },
    setActiveChat: session => calls.push(`active ${session ?? '-'}`),
    clear: session => calls.push(`clear ${session}`),
  };
  const make = () =>
    createPush({
      native,
      kv: { get: key => kv.get(key) ?? null, set: (key, value) => void kv.set(key, value), remove: key => void kv.delete(key) },
      phase: {
        current: () => world.phase,
        onChange(fn) {
          phaseListeners.add(fn);
          return () => phaseListeners.delete(fn);
        },
      },
      now: () => world.now,
      open: session => opened.push(session),
    });
  return {
    push: make(),
    make,
    world,
    calls,
    asks,
    opened,
    tap(json: string) {
      world.pending = json;
      for (const fn of nativeListeners) fn();
    },
    go(phase: Phase) {
      world.phase = phase;
      for (const fn of phaseListeners) fn(phase);
    },
    registered: () => calls.filter(call => call === 'register').length,
  };
}

describe('web push vectors made with the server code', () => {
  for (const [name, vector] of Object.entries(VECTORS)) {
    test(`${name} opens to its JSON`, () => {
      expect(unseal(vector.body)).toBe(vector.json);
    });
  }

  test('a damaged message does not open', () => {
    const body = Buffer.from(VECTORS.permission.body, 'base64url');
    body.writeUInt8(body.readUInt8(120) ^ 1, 120);
    expect(() => unseal(body.toString('base64url'))).toThrow();
  });

  test('the permission push keeps its request time', () => {
    const push = parsePush(unseal(VECTORS.permission.body));
    expect(push).toMatchObject({ kind: 'permission', session: 'claude-demo-app', since: 1766300000000, body: 'Run: npm test — ok? 🔔' });
    expect(push?.ask).toBeUndefined();
  });

  test('the question push carries the question', () => {
    expect(parsePush(unseal(VECTORS.question.body))?.ask).toEqual({ rid: 'r1', question: 'Which "database"?', options: ['Postgres', 'SQLite'] });
  });
});

describe('parsePush', () => {
  test('unknown fields and kinds are ignored', () => {
    expect(parsePush('{"title":"t","body":"b","url":"/","kind":"later","extra":{"a":1}}')).toMatchObject({ title: 't', kind: 'later' });
  });

  test('wrong types are dropped, never thrown', () => {
    const push = parsePush('{"title":5,"body":null,"url":[],"session":{},"since":"1","ask":{"rid":"r"}}');
    expect(push).toMatchObject({ title: '', body: '', url: '/' });
    expect(push?.session).toBeUndefined();
    expect(push?.since).toBeUndefined();
    expect(push?.ask).toBeUndefined();
  });

  test('text that is not an object is no push', () => {
    for (const json of ['', 'nope', 'null', '[]', '5']) expect(parsePush(json)).toBeNull();
  });
});

describe('chatOf', () => {
  const chat = (fields: object) => chatOf(parsePush(JSON.stringify(fields)));

  test('takes the session, else the link', () => {
    expect(chat({ session: 'claude-demo-app', url: '/?term=claude-other' })).toBe('claude-demo-app');
    expect(chat({ url: '/?term=claude-demo-app' })).toBe('claude-demo-app');
  });

  test('a push without a chat opens the list', () => {
    expect(chat({ url: '/' })).toBeNull();
    expect(chat({ url: '/?view=home&plan=demo', plan: 'demo', kind: 'plan' })).toBeNull();
    expect(chatOf(null)).toBeNull();
  });

  test('a name the server would refuse is not opened', () => {
    for (const session of ['../x', 'a b', 'a/b', 'a'.repeat(65)]) expect(chat({ session })).toBeNull();
    expect(chat({ url: 'https://example.com/?term=claude-demo-app' })).toBeNull();
  });
});

describe('a tap', () => {
  test('from a closed app waits for the screens, then opens once', () => {
    const { push, world, opened } = rig();
    world.pending = pushTo('claude-demo-app');
    push.start();
    expect(opened).toEqual([]);
    push.setReady(true);
    push.setReady(true);
    expect(opened).toEqual(['claude-demo-app']);
  });

  test('on an open app opens at once, each time', () => {
    const { push, tap, opened } = rig();
    push.start();
    push.setReady(true);
    tap(pushTo('claude-a'));
    tap(pushTo('claude-b'));
    tap(pushTo('claude-b'));
    expect(opened).toEqual(['claude-a', 'claude-b', 'claude-b']);
  });

  test('before pairing keeps only the last one', () => {
    const { push, tap, opened } = rig();
    push.start();
    tap(pushTo('claude-a'));
    tap(pushTo('claude-b'));
    push.setReady(true);
    expect(opened).toEqual(['claude-b']);
  });

  test('on a push that cannot be read opens the list', () => {
    const { push, tap, opened } = rig();
    push.start();
    push.setReady(true);
    tap('{}');
    tap('broken');
    expect(opened).toEqual([null, null]);
  });

  test('is not heard after stop', () => {
    const { push, tap, opened } = rig();
    const stop = push.start();
    push.setReady(true);
    stop();
    tap(pushTo('claude-a'));
    expect(opened).toEqual([]);
  });
});

describe('the chat on screen', () => {
  test('is told to the phone and its pushes are cleared', () => {
    const { push, calls } = rig({ 'push.wanted': '0' });
    push.start();
    push.showChat('claude-a');
    push.showChat(null);
    expect(calls).toEqual(['active claude-a', 'clear claude-a', 'active -']);
  });

  test('counts only while the app is in front', () => {
    const { push, calls, go } = rig({ 'push.wanted': '0' });
    push.start();
    push.showChat('claude-a');
    calls.length = 0;
    go('background');
    expect(calls).toEqual(['active -']);
    go('active');
    expect(calls).toEqual(['active -', 'active claude-a', 'clear claude-a']);
  });
});

describe('registration', () => {
  test('is asked for after the first chat, not at the first start', async () => {
    const { push, registered } = rig();
    push.start();
    push.setReady(true);
    expect(registered()).toBe(0);
    push.showChat('claude-a');
    await settle();
    expect(registered()).toBe(1);
    expect(push.status()).toEqual({ state: 'on', message: '' });
  });

  test('runs again at the next start and after six hours', async () => {
    const { push, make, world, go, registered } = rig({ 'push.wanted': '1' });
    push.start();
    push.setReady(true);
    await settle();
    push.showChat('claude-a');
    await settle();
    expect(registered()).toBe(1);
    world.now += REGISTER_MS;
    go('active');
    await settle();
    expect(registered()).toBe(2);
    make().setReady(true);
    await settle();
    expect(registered()).toBe(3);
  });

  test('a failure is shown and tried again after a minute', async () => {
    const { push, world, registered } = rig();
    world.status = { state: 'failed', message: 'no network' };
    push.setReady(true);
    push.showChat('claude-a');
    await settle();
    push.showChat('claude-b');
    await settle();
    expect(registered()).toBe(1);
    expect(push.status()).toEqual({ state: 'failed', message: 'no network' });
    world.now += RETRY_MS;
    push.showChat('claude-a');
    await settle();
    expect(registered()).toBe(2);
  });

  test('the permission is asked for once, then only by the button', async () => {
    const { push, make, world, asks, registered } = rig();
    world.status = { state: 'denied', message: 'off in the phone settings' };
    push.setReady(true);
    push.showChat('claude-a');
    await settle();
    expect(asks).toHaveLength(1);
    world.now += RETRY_MS;
    push.showChat('claude-b');
    await settle();
    const next = make();
    next.setReady(true);
    next.showChat('claude-a');
    await settle();
    expect(registered()).toBe(3);
    expect(asks).toHaveLength(1);
    await next.forget();
    next.showChat('claude-a');
    await settle();
    expect(asks).toHaveLength(1);
    await next.enable();
    expect(asks).toHaveLength(2);
  });

  test('a phone without Play services says so and is not asked at every chat', async () => {
    const { push, world, registered } = rig();
    world.status = { state: 'unavailable', message: 'no Play services' };
    push.setReady(true);
    push.showChat('claude-a');
    await settle();
    world.now += RETRY_MS;
    push.showChat('claude-b');
    await settle();
    expect(registered()).toBe(1);
    expect(push.status().state).toBe('unavailable');
  });

  test('turned off stays off until it is turned on', async () => {
    const { push, make, registered } = rig();
    push.setReady(true);
    push.showChat('claude-a');
    expect(await push.disable()).toEqual({ state: 'off', message: '' });
    push.showChat('claude-b');
    const next = make();
    next.setReady(true);
    next.showChat('claude-a');
    await settle();
    expect(registered()).toBe(1);
    expect((await next.enable()).state).toBe('on');
    expect(registered()).toBe(2);
  });

  test('an app the server does not take opens the chat but does not register', async () => {
    const { push, world, opened, registered } = rig({ 'push.wanted': '1' });
    world.pending = pushTo('claude-a');
    push.start();
    push.setReady(true, false);
    push.showChat('claude-a');
    await settle();
    expect(opened).toEqual(['claude-a']);
    expect(registered()).toBe(0);
    push.setReady(true, true);
    await settle();
    expect(registered()).toBe(1);
  });

  test('a phone paired with another server registers there', async () => {
    const { push, calls } = rig();
    push.setReady(true);
    push.showChat('claude-a');
    await settle();
    await push.forget();
    push.setReady(false);
    push.showChat(null);
    push.setReady(true);
    push.showChat('claude-b');
    await settle();
    expect(calls.filter(call => call.endsWith('register'))).toEqual(['register', 'unregister', 'register']);
  });

  test('a move that was cancelled registers with the old server again', async () => {
    const { push, calls } = rig();
    push.setReady(true);
    push.showChat('claude-a');
    await settle();
    void push.forget();
    push.restore();
    await settle();
    expect(calls.filter(call => call.endsWith('register'))).toEqual(['register', 'unregister', 'register']);
    expect(push.status().state).toBe('on');
  });

  test('a move that was cancelled leaves push off when it was off', async () => {
    const { push, calls } = rig();
    push.setReady(true);
    await push.disable();
    await push.forget();
    push.restore();
    push.showChat('claude-a');
    await settle();
    expect(calls).not.toContain('register');
  });

  test('a registration that answers after off does not turn it on again', async () => {
    const { push, world, calls } = rig();
    let answer = (_: PushStatus) => {};
    world.status = new Promise<PushStatus>(resolve => (answer = resolve)) as unknown as PushStatus;
    void push.enable();
    await settle();
    expect(await push.disable()).toEqual({ state: 'off', message: '' });
    answer({ state: 'on', message: '' });
    await settle();
    expect(calls).toEqual(['register', 'unregister', 'unregister']);
    expect(push.status()).toEqual({ state: 'off', message: '' });
  });

  test('off and a registration that answers at once run in order', async () => {
    const { push, calls } = rig();
    const states: string[] = [];
    push.subscribe(() => states.push(push.status().state));
    void push.enable();
    await push.disable();
    expect(calls).toEqual(['register', 'unregister']);
    expect(states).toEqual(['on', 'off']);
  });
});
