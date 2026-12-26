import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

const REPO = path.resolve(process.env.BEAST_DASH_REPO ?? path.join(import.meta.dir, '..', '..', 'beast-dashboard'));
const FAKE = path.join(import.meta.dir, '..', 'tests', 'e2e', 'fake-claude.cjs');
const PARTS = ['server.js', 'package.json', 'lib', 'bin', 'public', path.join('docs', 'guide'), path.join('test', 'fixtures')];
const SILENT = ['mise', 'tailscale', 'codex', 'gh', 'docker', 'systemctl', 'loginctl'];
const LIVE_PORT = 8787;

export interface Reply {
  status: number;
  body: any;
}

export interface SeededChat {
  name: string;
  sessionId: string;
}

export interface RealServer {
  url: string;
  port: number;
  root: string;
  project: string;
  start(): Promise<void>;
  stop(signal?: NodeJS.Signals): Promise<void>;
  code(): Promise<string>;
  call(method: 'GET' | 'POST', route: string, body?: unknown): Promise<Reply>;
  tick(): Promise<void>;
  newChat(text?: string): Promise<SeededChat>;
  seed(chat: SeededChat, lines: Record<string, unknown>[]): void;
  log(): string;
  close(): Promise<void>;
}

const sleep = (ms: number) => new Promise<void>(done => setTimeout(done, ms));

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() => (address && typeof address === 'object' && address.port !== LIVE_PORT ? resolve(address.port) : reject(new Error('no free port'))));
    });
  });
}

function script(file: string, body: string): void {
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
}

function processesOf(root: string): number[] {
  return readdirSync('/proc')
    .filter(id => /^\d+$/.test(id) && Number(id) !== process.pid)
    .filter(id => {
      try {
        return readFileSync(`/proc/${id}/environ`, 'utf8').includes(`HOME=${root}/home`);
      } catch {
        return false;
      }
    })
    .map(Number);
}

export async function realServer(): Promise<RealServer> {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'bdm-e2e-')));
  const at = (...parts: string[]) => path.join(root, ...parts);
  const app = at('app');
  const home = at('home');
  const bin = at('bin');
  const project = path.join(home, 'dev', 'alpha', 'one');
  const node = execFileSync('node', ['-p', 'process.execPath'], { encoding: 'utf8' }).trim();
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;

  for (const part of PARTS) cpSync(path.join(REPO, part), path.join(app, part), { recursive: true });
  for (const dir of [path.join(app, 'state'), project, bin, at('run'), at('tmux'), at('tmp')]) mkdirSync(dir, { recursive: true, mode: 0o700 });
  symlinkSync(node, path.join(bin, 'node'));
  for (const name of SILENT) script(path.join(bin, name), 'exit 1');
  script(path.join(bin, 'claude'), `[ "$1" = --version ] && echo '9.9.9 (Claude Code)' && exit 0\nexec '${node}' '${FAKE}' '${path.join(app, 'test', 'fixtures', 'fake-claude.js')}' '${path.join(app, 'bin', 'claude-hook.sh')}' "$@"`);
  writeFileSync(path.join(app, 'state', 'settings.json'), JSON.stringify({ port, autoExpose: false, devRoot: path.join(home, 'dev') }));
  writeFileSync(path.join(app, 'state', 'pairing.json'), JSON.stringify({ require: true, devices: [] }));

  const env = {
    PATH: `${bin}:/usr/local/bin:/usr/bin:/bin`,
    HOME: home,
    USER: 'e2e',
    LANG: 'C.UTF-8',
    SHELL: '/bin/bash',
    TERM: 'xterm-256color',
    TMPDIR: at('tmp'),
    TMUX_TMPDIR: at('tmux'),
    XDG_RUNTIME_DIR: at('run'),
    BD_TEST: '1',
    BD_FAKE_CLAUDE: path.join(bin, 'claude'),
    BEAST_PLANS_DIR: at('plans'),
    BD_SPECIALISTS_DIR: at('specialists'),
    BD_SKILLS_HOME: home,
    BD_PROVIDERS_FILE: at('providers.json'),
    FAKE_AUTH_DIR: at('fake-auth'),
  };
  for (const args of [['init', '-q', '-b', 'main'], ['-c', 'user.name=e2e', '-c', 'user.email=e2e@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'Start']]) execFileSync('git', args, { cwd: project, env });
  let proc: ChildProcess | null = null;

  const local = () => readFileSync(path.join(app, 'state', 'local-token'), 'utf8').trim();
  const log = () => (existsSync(at('server.log')) ? readFileSync(at('server.log'), 'utf8') : '');

  async function call(method: 'GET' | 'POST', route: string, body?: unknown): Promise<Reply> {
    const res = await fetch(`${url}/api/${route}`, {
      method,
      headers: { authorization: `Bearer ${local()}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: await res.json() };
  }

  async function start(): Promise<void> {
    const child = spawn(node, ['server.js'], { cwd: app, env, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', d => appendFileSync(at('server.log'), d));
    child.stderr.on('data', d => appendFileSync(at('server.log'), d));
    proc = child;
    for (let i = 0; i < 300; i++) {
      if (child.exitCode !== null) break;
      if (await fetch(`${url}/api/version`).then(r => r.ok, () => false)) return;
      await sleep(100);
    }
    throw new Error(`the server copy did not start:\n${log().slice(-2000)}`);
  }

  async function stop(signal: NodeJS.Signals = 'SIGTERM'): Promise<void> {
    const child = proc;
    proc = null;
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const gone = new Promise<void>(done => child.once('exit', () => done()));
    child.kill(signal);
    await Promise.race([gone, sleep(3000).then(() => child.kill('SIGKILL'))]);
    await gone;
  }

  async function close(): Promise<void> {
    await stop();
    for (let i = 0; i < 20; i++) {
      const left = processesOf(root);
      if (!left.length) break;
      for (const pid of left) {
        try {
          process.kill(pid, i < 10 ? 'SIGTERM' : 'SIGKILL');
        } catch {
          continue;
        }
      }
      await sleep(100);
    }
    rmSync(root, { recursive: true, force: true });
  }

  async function newChat(text?: string): Promise<SeededChat> {
    const r = await call('POST', 'chat-new', { cwd: project, ...(text === undefined ? { empty: true } : { text }) });
    if (r.status !== 200 || !r.body.ok) throw new Error(`chat-new: ${r.status} ${JSON.stringify(r.body)}`);
    return { name: r.body.name, sessionId: r.body.sessionId };
  }

  function seed(chat: SeededChat, lines: Record<string, unknown>[]): void {
    const dir = path.join(home, '.claude', 'projects', project.replace(/[^A-Za-z0-9]/g, '-'));
    mkdirSync(dir, { recursive: true });
    let parentUuid: string | null = null;
    const text = lines.map(line => {
      const record: Record<string, unknown> = { uuid: randomUUID(), parentUuid, isSidechain: false, entrypoint: 'sdk-cli', sessionId: chat.sessionId, cwd: project, version: '9.9.9', ...line };
      parentUuid = String(record.uuid);
      return JSON.stringify(record) + '\n';
    });
    appendFileSync(path.join(dir, `${chat.sessionId}.jsonl`), text.join(''));
  }

  try {
    await start();
  } catch (e) {
    await close();
    throw e;
  }
  return {
    url,
    port,
    root,
    project,
    start,
    stop,
    code: async () => (await call('POST', 'pair/code', {})).body.code,
    call,
    tick: async () => void (await call('POST', 'schedule', { session: 'tick', prompts: [] })),
    newChat,
    seed,
    log,
    close,
  };
}
