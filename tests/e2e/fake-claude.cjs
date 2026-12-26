const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');

const [fake, hook, ...args] = process.argv.slice(2);
const flag = name => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const config = process.env.CLAUDE_CONFIG_DIR || path.join(process.env.HOME, '.claude');
const folder = path.join(config, 'projects', process.cwd().replace(/[^A-Za-z0-9]/g, '-'));
const S = { sid: flag('--resume') || flag('--session-id'), parent: null, inTurn: false, late: false, said: '' };
const LATE = 900;

const fileOf = sid => path.join(folder, `${sid}.jsonl`);
const lastUuid = sid => {
  try {
    const lines = fs.readFileSync(fileOf(sid), 'utf8').trim().split('\n');
    return JSON.parse(lines.at(-1)).uuid ?? null;
  } catch {
    return null;
  }
};
S.parent = lastUuid(S.sid);

function record(o) {
  const uuid = o.uuid || randomUUID();
  const file = fileOf(S.sid);
  const line = JSON.stringify({ parentUuid: S.parent, isSidechain: false, entrypoint: 'sdk-cli', cwd: process.cwd(), sessionId: S.sid, version: '9.9.9', timestamp: new Date().toISOString(), ...o, uuid }) + '\n';
  S.parent = uuid;
  const write = () => {
    fs.mkdirSync(folder, { recursive: true });
    fs.appendFileSync(file, line);
  };
  if (S.late && o.type !== 'user') setTimeout(write, LATE);
  else write();
}

function fire(event, body = {}) {
  const p = spawn('bash', [hook], { stdio: ['pipe', 'ignore', 'ignore'], detached: true });
  p.on('error', () => {});
  p.stdin.end(JSON.stringify({ hook_event_name: event, session_id: S.sid, transcript_path: fileOf(S.sid), cwd: process.cwd(), ...body }));
}

const textOf = content => (typeof content === 'string' ? content : content.filter(b => b.type === 'text').map(b => b.text).join('\n'));

function onLine(o) {
  if (o.type === 'system' && o.subtype === 'init' && o.session_id !== S.sid) {
    S.sid = o.session_id;
    S.parent = lastUuid(S.sid);
    fire('SessionStart', { source: 'clear' });
  }
  if (o.type === 'user' && o.isReplay) {
    const text = textOf(o.message.content);
    if (S.inTurn) return record({ type: 'attachment', attachment: { type: 'queued_command', commandMode: 'prompt', prompt: text, source_uuid: o.uuid } });
    S.inTurn = true;
    S.late = text.startsWith('late transcript');
    record({ type: 'user', uuid: o.uuid, message: { role: 'user', content: o.message.content } });
    return fire('UserPromptSubmit', { prompt: text });
  }
  if (o.type === 'assistant') {
    record({ type: 'assistant', message: { role: 'assistant', model: 'claude-fake-1', usage: { input_tokens: 0, output_tokens: 0 }, ...o.message } });
    for (const b of o.message.content) {
      if (b?.type === 'text') S.said = b.text;
      if (b?.type === 'tool_use') fire('PreToolUse', { tool_name: b.name, tool_input: b.input });
    }
    return;
  }
  if (o.type === 'user' && Array.isArray(o.message?.content)) return record({ type: 'user', message: o.message });
  if (o.type !== 'result') return;
  S.inTurn = false;
  if (/^aborted/.test(o.terminal_reason || '')) return record({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user]' }] } });
  record({ type: 'system', subtype: 'stop_hook_summary', hookCount: 1 });
  fire('Stop', { last_assistant_message: S.said, background_tasks: [] });
}

const child = spawn(process.execPath, [fake, ...args], { stdio: ['pipe', 'pipe', 'inherit'] });
process.stdin.pipe(child.stdin);
child.stdin.on('error', () => {});
let rest = '';
child.stdout.setEncoding('utf8');
child.stdout.on('data', d => {
  const lines = (rest + d).split('\n');
  rest = lines.pop();
  for (const line of lines) {
    if (line.trim()) onLine(JSON.parse(line));
    process.stdout.write(line + '\n');
  }
});
child.on('exit', (code, signal) => process.exit(signal ? 1 : code));
process.on('SIGTERM', () => child.kill('SIGTERM'));
fire('SessionStart', { source: flag('--resume') ? 'resume' : 'startup' });
