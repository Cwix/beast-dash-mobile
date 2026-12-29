import type {
  Answers,
  CodexModel,
  DashState,
  Decision,
  FileContent,
  FileLocation,
  HttpRequest,
  HttpResponse,
  IosPushSubscription,
  NewChatReply,
  NewChatRequest,
  PairMode,
  PairReply,
  PastPage,
  PlanDetail,
  PlanSummary,
  Ports,
  PushKey,
  PushReply,
  Server,
  SideReply,
  ToolDetail,
  TranscribeReply,
  TranscriptPage,
  UploadReply,
  VersionInfo,
  VoiceStatus,
  WebPushSubscription,
  WriteReply,
} from './contract';

export type ApiFailure = 'unpaired' | 'already-answered' | 'lost' | 'refused';

export type Reply<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; failure: ApiFailure; status: number | null; error: string };

export interface Api {
  version(): Promise<Reply<VersionInfo>>;
  pairMode(): Promise<Reply<PairMode>>;
  pair(code: string, label: string): Promise<Reply<PairReply>>;
  pairRemove(id: string): Promise<Reply<WriteReply>>;
  state(): Promise<Reply<DashState>>;
  events(signal: AbortSignal): Promise<HttpResponse>;
  live(session: string, signal: AbortSignal): Promise<HttpResponse>;
  transcript(session: string, options?: { n?: number; ver?: string | null }): Promise<Reply<TranscriptPage>>;
  past(session: string, from: { sid: string; before: string; ts?: number | null; n?: number }): Promise<Reply<PastPage>>;
  tool(id: string, from: { session: string } | { file: string }): Promise<Reply<ToolDetail>>;
  send(session: string, text: string, msgId?: string): Promise<Reply<WriteReply>>;
  schedule(session: string, prompts: string[], msgId?: string): Promise<Reply<WriteReply>>;
  scheduleNow(id: string): Promise<Reply<WriteReply>>;
  scheduleRemove(id: string): Promise<Reply<WriteReply>>;
  stop(session: string): Promise<Reply<WriteReply>>;
  hlAnswer(session: string, rid: string, decision: Decision, answers?: Answers, message?: string, scope?: 'session'): Promise<Reply<WriteReply>>;
  answer(session: string, since: number, choice: Decision): Promise<Reply<WriteReply>>;
  chatNew(request: NewChatRequest): Promise<Reply<NewChatReply>>;
  sideOpen(session: string): Promise<Reply<SideReply>>;
  codexModels(account: string): Promise<Reply<{ models: CodexModel[] }>>;
  plans(): Promise<Reply<{ plans: PlanSummary[] }>>;
  plan(id: string): Promise<Reply<PlanDetail>>;
  planAnswer(id: string, q: string, text: string): Promise<Reply<WriteReply>>;
  watching(id: string, session: string | null, active: boolean): Promise<Reply<WriteReply>>;
  claudeSeen(session: string): Promise<Reply<{ ok: boolean; seenAt?: number }>>;
  pasteImage(body: ArrayBuffer, file: { ext: string; name?: string; session?: string }): Promise<Reply<UploadReply>>;
  voice(): Promise<Reply<VoiceStatus>>;
  warmVoice(): Promise<Reply<VoiceStatus>>;
  transcribe(audio: ArrayBuffer, options?: { lang?: string; retry?: boolean; redo?: boolean }): Promise<Reply<TranscribeReply>>;
  pushKey(): Promise<Reply<PushKey>>;
  pushSubscribe(subscription: WebPushSubscription, label: string): Promise<Reply<PushReply>>;
  pushUnsubscribe(endpoint: string): Promise<Reply<PushReply>>;
  pushIosSubscribe(subscription: IosPushSubscription): Promise<Reply<PushReply>>;
  pushIosUnsubscribe(token: string): Promise<Reply<PushReply>>;
  locate(path: string): Promise<Reply<FileLocation>>;
  read(id: string, path: string): Promise<Reply<FileContent>>;
  fileUrl(id: string, path: string): string;
  imageUrl(path: string): string;
  iconUrl(icon: string): string;
  headers(): Record<string, string>;
}

type Query = Record<string, string | number | boolean | null | undefined>;

const ANSWER_MS = 15_000;
const NEW_CHAT_MS = 40_000;
const UPLOAD_MS = 120_000;
const READ_MS = 60_000;
const MAYBE_TAKEN = ['runner did not answer', 'runner went away'];
const ANSWERED = ['no such request', 'that question is no longer open'];

export function createApi(ports: Pick<Ports, 'http' | 'after'>, server: Pick<Server, 'url' | 'token'>): Api {
  const root = server.url.replace(/\/+$/, '');
  const headers = (): Record<string, string> => (server.token ? { authorization: `Bearer ${server.token}` } : {});
  const address = (path: string, query: Query = {}) => {
    const pairs = Object.entries(query).flatMap(([key, value]) => (value == null ? [] : [`${key}=${encodeURIComponent(value)}`]));
    return `${root}/api/${path}${pairs.length ? `?${pairs.join('&')}` : ''}`;
  };

  const call = async <T>(request: HttpRequest, ms = ANSWER_MS): Promise<Reply<T>> => {
    const abort = new AbortController();
    let cancel = () => {};
    const lost = (error: string): Reply<T> => ({ ok: false, failure: 'lost', status: null, error });
    const late = new Promise<Reply<T>>(resolve => {
      cancel = ports.after(ms, () => {
        resolve(lost('The server did not answer in time'));
        abort.abort();
      });
    });
    const exchange = async () => {
      const response = await ports.http({ ...request, headers: { ...headers(), ...request.headers }, signal: abort.signal });
      return replyOf<T>(response.status, await response.text());
    };
    try {
      return await Promise.race([exchange(), late]);
    } catch {
      return lost('No connection to the server');
    } finally {
      cancel();
    }
  };

  const get = <T>(path: string, query?: Query, ms?: number) => call<T>({ method: 'GET', url: address(path, query) }, ms);
  const post = <T>(path: string, body: unknown, ms?: number) =>
    call<T>({ method: 'POST', url: address(path), headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }, ms);
  const upload = <T>(path: string, query: Query, body: ArrayBuffer) =>
    call<T>({ method: 'POST', url: address(path, query), headers: { 'content-type': 'application/octet-stream' }, body }, UPLOAD_MS);
  const stream = (path: string, signal: AbortSignal) =>
    ports.http({ method: 'GET', url: address(path), headers: { ...headers(), accept: 'text/event-stream' }, signal });

  return {
    version: () => get('version'),
    pairMode: () => get('pair'),
    pair: (code, label) => post('pair', { code, label, kind: 'tool' }),
    pairRemove: id => post('pair/remove', { id }),
    state: () => get('state'),
    events: signal => stream('events', signal),
    live: (session, signal) => stream(`hl-live/${encodeURIComponent(session)}`, signal),
    transcript: (session, { n, ver } = {}) => get(`transcript/${encodeURIComponent(session)}`, { n, v: ver }),
    past: (session, { sid, before, ts, n }) => get(`transcript-past/${encodeURIComponent(session)}`, { sid, before, ts, n }),
    tool: (id, from) => get('transcript-tool', { ...from, id }),
    send: (session, text, msgId) => post('send', { session, text, msgId }),
    schedule: (session, prompts, msgId) => post('schedule', { session, prompts, whenFree: true, msgId }),
    scheduleNow: id => post('schedule-now', { id }),
    scheduleRemove: id => post('schedule-remove', { id }),
    stop: session => post('key', { session, key: 'esc' }),
    hlAnswer: (session, rid, decision, answers, message, scope) => post('hl-answer', { session, rid, decision, answers, message, scope }),
    answer: (session, since, choice) => post('answer', { session, since, choice }),
    chatNew: request => post('chat-new', request, NEW_CHAT_MS),
    sideOpen: session => post('side-open', { session }, NEW_CHAT_MS),
    codexModels: account => post('codex-models', { account }, NEW_CHAT_MS),
    plans: () => get('plans'),
    plan: id => get(`plan/${id.split('/').map(encodeURIComponent).join('/')}`),
    planAnswer: (id, q, text) => post('plan-answer', { id, q, text }),
    watching: (id, session, active) => post('watching', { id, session, active }),
    claudeSeen: session => post('claude-seen', { session }),
    pasteImage: (body, { ext, name, session }) => upload('paste-image', { ext, name, session }, body),
    voice: () => get('transcribe'),
    warmVoice: () => post('transcribe/warm', {}),
    transcribe: (audio, { lang, retry, redo } = {}) => upload('transcribe', { lang, retry: retry ? 1 : null, redo: redo ? 1 : null }, audio),
    pushKey: () => get('push/key'),
    pushSubscribe: (subscription, label) => post('push-subscribe', { subscription, label }),
    pushUnsubscribe: endpoint => post('push-unsubscribe', { endpoint }),
    pushIosSubscribe: subscription => post('push-ios-subscribe', subscription),
    pushIosUnsubscribe: token => post('push-ios-unsubscribe', { token }),
    locate: path => get('locate-file', { p: path }),
    read: (id, path) => get(`read/${encodeURIComponent(id)}`, { path }, READ_MS),
    fileUrl: (id, path) => address(`download/${encodeURIComponent(id)}`, { path, inline: 1 }),
    imageUrl: path => address('locate-file', { p: path, image: 1 }),
    iconUrl: icon => `${root}${icon}`,
    headers,
  };
}

function replyOf<T>(status: number, text: string): Reply<T> {
  const data = parse(text);
  const error = typeof data?.error === 'string' ? data.error : `The server answered ${status}`;
  if (status === 401 && data?.pair === true) return { ok: false, failure: 'unpaired', status, error };
  if (status === 502 || status === 504 || MAYBE_TAKEN.includes(error)) return { ok: false, failure: 'lost', status, error };
  if (status === 409 && ANSWERED.some(start => error.startsWith(start))) return { ok: false, failure: 'already-answered', status, error };
  // The server sends the full detail of a tool call that failed with status 404.
  if (status === 404 && data && typeof data.id === 'string') return { ok: true, status, data: data as T };
  if (status < 200 || status > 299) return { ok: false, failure: 'refused', status, error };
  if (!data) return { ok: false, failure: 'lost', status, error: 'The answer was not complete' };
  if (data.ok === false) return { ok: false, failure: 'refused', status, error };
  return { ok: true, status, data: data as T };
}

function parse(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
