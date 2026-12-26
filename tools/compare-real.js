#!/usr/bin/env node
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const REPO = path.resolve(process.argv[2] || path.join(import.meta.dirname, '..', '..', 'beast-dashboard'));
const SKIP = ['state', 'state-backups', '.git', 'node_modules', 'whisper/.venv', '.claude/worktrees'].map(p => path.join(REPO, p));
const SESSION = 'claude-demo-app', SID = '00000000-0000-4000-8000-000000000001';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bdm-real-'));
const copy = path.join(tmp, 'copy'), home = path.join(tmp, 'home'), sockets = path.join(tmp, 'tmux'), project = path.join(home, 'dev', 'demo-app');
const { TMUX, TMUX_PANE, CLAUDE_CONFIG_DIR, ...rest } = process.env;
const env = {
  ...rest, HOME: home, TMUX_TMPDIR: sockets, BD_TEST: '1', BEAST_PLANS_DIR: path.join(tmp, 'plans'), BD_SPECIALISTS_DIR: path.join(tmp, 'specialists'),
  BD_SKILLS_HOME: path.join(tmp, 'skills'), BD_PROVIDERS_FILE: path.join(tmp, 'providers.json'), FAKE_AUTH_DIR: path.join(tmp, 'auth'),
};

const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const freePort = () => new Promise(done => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); }); });

function transcript() {
  const now = Date.now();
  let n = 0, parentUuid = null;
  const line = (type, message, extra) => {
    const uuid = `10000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
    const out = { parentUuid, isSidechain: false, type, uuid, timestamp: new Date(now - (20 - n) * 1000).toISOString(), sessionId: SID, cwd: project, version: '9.9.9', gitBranch: 'main', message, ...extra };
    parentUuid = uuid;
    return out;
  };
  const says = (...content) => line('assistant', { id: `msg_demo_${n}`, type: 'message', role: 'assistant', model: 'claude-opus-5-5', content, usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } });
  const uses = (id, name, input) => says({ type: 'tool_use', id, name, input });
  const gives = (id, content, toolUseResult) => line('user', { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content }] }, { toolUseResult });
  const orders = path.join(project, 'orders.ts'), migration = path.join(project, 'index.ts');
  return [
    line('user', { role: 'user', content: 'Searching orders is slow. Find out why.' }, { userType: 'external', permissionMode: 'default' }),
    uses('toolu_demo_grep', 'Grep', { pattern: 'findOrders', path: 'src' }), gives('toolu_demo_grep', 'Found 4 files', { mode: 'files_with_matches', numFiles: 4, filenames: [] }),
    uses('toolu_demo_read', 'Read', { file_path: orders }), gives('toolu_demo_read', '1\tconst a = 1;', { type: 'text', file: { filePath: orders, content: 'const a = 1;', numLines: 118, startLine: 1, totalLines: 118 } }),
    says({ type: 'text', text: 'There is no index for that pair.' }),
    uses('toolu_demo_write', 'Write', { file_path: migration, content: 'const b = 2;\n' }), gives('toolu_demo_write', 'File created', { type: 'create', filePath: migration, content: 'const b = 2;\n', structuredPatch: [] }),
    uses('toolu_demo_bash', 'Bash', { command: 'npm run migrate', description: 'Run the migration' }),
  ].map(x => JSON.stringify(x)).join('\n') + '\n';
}

function prepare(port) {
  fs.cpSync(REPO, copy, { recursive: true, verbatimSymlinks: true, filter: from => !SKIP.includes(from) });
  fs.mkdirSync(sockets, { mode: 0o700 });
  put(path.join(project, 'package.json'), '{"name":"demo-app"}\n');
  execFileSync('git', ['init', '-q', '-b', 'main', project], { env });
  execFileSync('git', ['-C', project, 'add', '.'], { env });
  execFileSync('git', ['-C', project, '-c', 'user.name=Demo', '-c', 'user.email=demo@example.com', 'commit', '-qm', 'Start'], { env });
  const file = path.join(home, '.claude', 'projects', 'demo', `${SID}.jsonl`), now = Date.now();
  put(file, transcript());
  put(path.join(copy, 'state', 'settings.json'), JSON.stringify({
    port, autoExpose: false, devRoot: path.join(home, 'dev'), accounts: [{ id: 'work', dir: path.join(home, '.claude-work') }, { id: 'codex', dir: path.join(home, '.codex-codex'), provider: 'codex' }],
    accountLabels: { personal: 'Personal', work: 'Work', codex: 'Codex' }, folderAccounts: [{ path: project, account: 'personal', accounts: ['personal', 'work'] }],
  }));
  put(path.join(copy, 'state', 'claude-sessions.json'), JSON.stringify({
    [SESSION]: { tmux: SESSION, account: 'personal', sessionId: SID, cwd: project, transcriptPath: file, state: 'idle', since: now, firstSeen: now, mode: 'chat', specialist: null },
  }));
  execFileSync('tmux', ['new-session', '-d', '-s', SESSION, '-c', project, 'sleep 600'], { env });
}

const get = (url, token) => fetch(url, { headers: token ? { authorization: `Bearer ${token}` } : {} });

async function until(read) {
  for (let i = 0; i < 120; i++) {
    if (await read().catch(() => false)) return;
    await new Promise(done => setTimeout(done, 250));
  }
  throw new Error('The copy did not get ready in time');
}

async function main() {
  const port = await freePort(), url = `http://127.0.0.1:${port}`;
  let server;
  try {
    prepare(port);
    server = spawn('node', ['server.js'], { cwd: copy, env, stdio: ['ignore', fs.openSync(path.join(tmp, 'server.log'), 'w'), 'inherit'] });
    await until(async () => (await get(`${url}/api/version`)).ok);
    const bdPair = (...args) => execFileSync('node', [path.join(copy, 'bin', 'bd-pair'), ...args], { env: { ...env, BEAST_DASH_PORT: String(port) }, encoding: 'utf8' }).split('\n')[0].trim();
    const first = await fetch(`${url}/api/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: bdPair(), label: 'Setup', kind: 'tool' }) });
    const { token } = await first.json();
    bdPair('on');
    await until(async () => {
      const { projects, runtime } = await (await get(`${url}/api/state`, token)).json();
      return projects.some(p => p.git) && runtime.sessions.some(s => s.name === SESSION && s.claude);
    });
    const run = spawnSync(process.env.BUN || path.join(os.homedir(), '.bun', 'bin', 'bun'), ['test', 'tests/fixtures.test.ts', '-t', 'a real server'], {
      cwd: path.join(import.meta.dirname, '..'), stdio: 'inherit', env: { ...process.env, BEAST_REAL: url, BEAST_REAL_CODE: bdPair(), BEAST_REAL_SESSION: SESSION },
    });
    process.exitCode = run.status ?? 1;
  } finally {
    spawnSync('tmux', ['kill-session', '-t', SESSION], { env, stdio: 'ignore' });
    if (server && server.exitCode === null) await new Promise(done => { server.once('exit', done); server.kill(); setTimeout(() => server.kill('SIGKILL'), 3000).unref(); });
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
  }
}

main().catch(e => { console.error(e.message); process.exitCode = 1; });
