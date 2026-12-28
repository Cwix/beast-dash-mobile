import type { CodexModel, DashState, Link, Session } from './contract';
import { menuWrite } from './newchat';
import type { Write, WriteResult } from './outbox';

export interface ModelChoice {
  id: string;
  name: string;
  about: string;
  efforts: string[];
}

const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

export const MODELS: ModelChoice[] = [
  { id: 'opus', name: 'Opus', about: 'deep work', efforts: EFFORTS },
  { id: 'sonnet', name: 'Sonnet', about: 'balanced, faster', efforts: EFFORTS },
  { id: 'haiku', name: 'Haiku', about: 'quick and cheap', efforts: EFFORTS },
  { id: 'fable', name: 'Fable', about: 'frontier', efforts: EFFORTS },
  { id: 'default', name: 'Default', about: 'account default', efforts: EFFORTS },
];

export const codexChoices = (models: CodexModel[]): ModelChoice[] =>
  models.map(({ id, name, isDefault, efforts }) => ({ id, name, about: isDefault ? 'default' : '', efforts }));

export function modelName(id: string | null | undefined): string | null {
  if (!id) return null;
  if (/^(gpt|o\d|codex)/i.test(id)) return id;
  const match = id.match(/^(?:claude-)?([a-z]+)(?:-(\d{1,2})(?:-(\d{1,2}))?)?(?:-\d{8})?(?:\[(\w+)\])?$/i);
  if (!match) return id;
  const [, family = '', major, minor, size] = match;
  const version = major ? ` ${minor ? `${major}.${minor}` : major}` : '';
  return `${family.charAt(0).toUpperCase()}${family.slice(1)}${version}${size ? ` · ${size.toUpperCase()}` : ''}`;
}

export const runsOn = (session: Session | undefined): string | null => {
  const name = modelName(session?.claude?.model);
  return name && [name, session?.claude?.effort].filter(Boolean).join(' · ');
};

export function currentChoice(model: string | null | undefined, choices: ModelChoice[]): ModelChoice | undefined {
  const family = model?.match(/opus|sonnet|haiku|fable/i)?.[0].toLowerCase();
  return choices.find(choice => choice.id === model) ?? choices.find(choice => choice.id === (model ? family : 'default'));
}

export const isCodex = (state: DashState | null, session: Session): boolean =>
  (state?.settings.accounts ?? []).some(login => login.id === session.claude?.account && login.provider === 'codex');

export const switchModel = (write: Write, link: Link, session: string, change: { model: string } | { effort: string }): Promise<WriteResult> =>
  menuWrite(write, link, 'claude-model', { session, ...change });
