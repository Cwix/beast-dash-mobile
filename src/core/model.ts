import type { CodexModel, DashState, Link, Session } from './contract';
import { menuWrite } from './newchat';
import type { Write, WriteResult } from './outbox';
import SHARED_CHAT from './shared-chat.cjs';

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

export const modelName: (id: string | null | undefined) => string | null = SHARED_CHAT.modelName;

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
