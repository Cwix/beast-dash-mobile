import { describe, expect, test } from 'bun:test';
import type { Server } from '../src/core/contract';
import { createPairLinks, moveSecrets, parsePairLink } from '../src/core/link';
import { PUSH_OFF_MS } from '../src/core/newchat';

const BOX = 'https://box.tail1.ts.net';
const linkTo = (address: string, code = 'ABCD-2345') => `beastdash://pair?address=${encodeURIComponent(address)}&code=${code}`;

describe('parsePairLink', () => {
  test('reads the link of the dashboard', () => {
    expect(parsePairLink('beastdash://pair?address=https%3A%2F%2Fbox.tail1.ts.net&code=ABCD-2345')).toEqual({ address: BOX, code: 'ABCD-2345' });
    expect(parsePairLink(linkTo('https://box.local:8443', 'WXYZ-6789'))).toEqual({ address: 'https://box.local:8443', code: 'WXYZ-6789' });
    expect(parsePairLink(linkTo('https://10.0.0.5'))?.address).toBe('https://10.0.0.5');
  });

  const good = linkTo(BOX);
  const address = encodeURIComponent(BOX);
  test.each([
    ['nothing', ''],
    ['another scheme', good.replace('beastdash', 'https')],
    ['a scheme in capitals', good.replace('beastdash', 'BEASTDASH')],
    ['another host', good.replace('//pair', '//open')],
    ['a longer host', good.replace('//pair', '//pair.evil')],
    ['a path', good.replace('//pair', '//pair/')],
    ['a user', good.replace('//pair', '//me@pair')],
    ['text before', ` ${good}`],
    ['text after', `${good} `],
    ['a line break after', `${good}\n`],
    ['a fragment', `${good}#x`],
    ['an extra parameter', `${good}&go=1`],
    ['an extra parameter first', good.replace('?', '?go=1&')],
    ['a repeated code', `${good}&code=ABCD-2345`],
    ['a repeated address', good.replace('&code', `&address=${address}&code`)],
    ['the other order', `beastdash://pair?code=ABCD-2345&address=${address}`],
    ['no code', `beastdash://pair?address=${address}`],
    ['no address', 'beastdash://pair?address=&code=ABCD-2345'],
    ['an address that is not encoded', `beastdash://pair?address=${BOX}&code=ABCD-2345`],
    ['an address encoded twice', linkTo(address)],
    ['a broken escape', 'beastdash://pair?address=https%3A%2F%2Fbox%E0%A4%A&code=ABCD-2345'],
  ])('ignores %s', (_, url) => expect(parsePairLink(url)).toBeNull());

  test.each([
    'http://box.tail1.ts.net', 'javascript:alert(1)', 'box.tail1.ts.net', `${BOX}/`, `${BOX}/login`, `${BOX}?a=1`, `${BOX}#a`, 'https://me@box.tail1.ts.net',
    'https://box.tail1.ts.net@evil.com', 'https://me:pw@evil.com', 'https://', 'https://BOX.tail1.ts.net', 'https://box.tail1.ts.net:443', 'https://bоx.tail1.ts.net',
    'https://box.tail1.ts.net\\.evil.com', 'https://box .ts.net', 'https://box\n.ts.net', 'https://box:99999', `https://${'a.'.repeat(130)}com`,
  ])('ignores the address %j', url => expect(parsePairLink(linkTo(url))).toBeNull());

  test.each(['ABCD2345', 'abcd-2345', 'ABCD-234', 'ABCD-23456', 'ABC-D2345', 'ABCD-0345', 'ABCD-1345', 'ABCI-2345', 'ABCO-2345', 'ABCD%2D2345', ''])(
    'ignores the code %j',
    code => expect(parsePairLink(linkTo(BOX, code))).toBeNull(),
  );
});

describe('the waiting link', () => {
  test('the same link twice is one link, another one replaces it', () => {
    const links = createPairLinks();
    let told = 0;
    links.subscribe(() => told++);
    links.receive(linkTo(BOX));
    const first = links.current();
    links.receive(linkTo(BOX));
    expect(links.current()).toBe(first);
    expect(told).toBe(1);
    links.receive(linkTo('https://other.ts.net'));
    expect(links.current()?.address).toBe('https://other.ts.net');
    expect(links.current()?.id).not.toBe(first?.id);
    links.receive('beastdash://pair?address=x');
    expect(links.current()?.address).toBe('https://other.ts.net');
  });

  test('the same link counts again after an edit and after it was cleared', () => {
    const links = createPairLinks();
    links.receive(linkTo(BOX));
    links.edited();
    links.receive(linkTo(BOX));
    expect(links.current()?.id).toBe(2);
    links.clear();
    expect(links.current()).toBeNull();
    links.receive(linkTo(BOX));
    expect(links.current()?.id).toBe(3);
  });

  test('a link during a pairing request is dropped', () => {
    const links = createPairLinks();
    links.setBusy(true);
    links.receive(linkTo(BOX));
    links.setBusy(false);
    expect(links.current()).toBeNull();
  });
});

describe('moving to another server', () => {
  const from: Server = { url: BOX, token: 'old', deviceId: 'old', name: 'box' };
  const to: Server = { url: 'https://other.ts.net', token: 'new', deviceId: 'new', name: 'other' };

  function phone(wanted: () => boolean, pushOff?: () => Promise<unknown>) {
    const steps: string[] = [];
    const timers: { ms: number; fn: () => void }[] = [];
    const secrets = moveSecrets({
      from,
      wanted,
      pushOff: pushOff ?? (async () => steps.push('push off')),
      pushBack: () => void steps.push('push back'),
      ports: {
        secrets: { read: async () => from, write: async server => void steps.push(`write ${server?.token}`) },
        after(ms, fn) {
          timers.push({ ms, fn });
          return () => {};
        },
      },
    });
    return { steps, timers, secrets };
  }

  test('turns push off on the old server before its key is replaced', async () => {
    const { steps, secrets } = phone(() => true);
    await secrets.write(to);
    expect(steps).toEqual(['push off', 'write new']);
  });

  test('keeps push when the server is the same', async () => {
    const { steps, secrets } = phone(() => true);
    await secrets.write({ ...from, token: 'again' });
    expect(steps).toEqual(['write again']);
  });

  test('writes nothing after a cancel, also when it comes during the last step', async () => {
    const early = phone(() => false);
    expect(early.secrets.write(to)).rejects.toThrow('Cancelled');
    let wanted = true;
    const late = phone(() => wanted, async () => {
      wanted = false;
    });
    expect(late.secrets.write(to)).rejects.toThrow('Cancelled');
    await Bun.sleep(0);
    expect(early.steps).toEqual([]);
    expect(late.steps).toEqual(['push back']);
  });

  test('an old server that fails or does not answer does not hold the phone', async () => {
    const failing = phone(() => true, () => Promise.reject(new Error('down')));
    await failing.secrets.write(to);
    expect(failing.steps).toEqual(['write new']);
    const silent = phone(() => true, () => new Promise(() => {}));
    const written = silent.secrets.write(to);
    await Bun.sleep(0);
    expect(silent.steps).toEqual([]);
    expect(silent.timers[0]!.ms).toBe(PUSH_OFF_MS);
    silent.timers[0]!.fn();
    await written;
    expect(silent.steps).toEqual(['write new']);
  });
});
