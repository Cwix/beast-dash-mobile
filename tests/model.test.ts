import { expect, test } from 'bun:test';
import type { DashState, Session } from '../src/core/contract';
import { codexChoices, currentChoice, isCodex, modelName, MODELS, runsOn, switchModel } from '../src/core/model';
import { killChat } from '../src/core/newchat';
import type { WriteOutcome } from '../src/core/outbox';

const chat = (claude: Partial<NonNullable<Session['claude']>>) => ({ name: 'claude-one', claude }) as Session;

test('a model id reads as on the web', () => {
  expect(modelName('claude-opus-5-6')).toBe('Opus 5.6');
  expect(modelName('claude-opus-5[1m]')).toBe('Opus 5 · 1M');
  expect(modelName('claude-haiku-4-5-20251001')).toBe('Haiku 4.5');
  expect(modelName('claude-sonnet-4-20250514')).toBe('Sonnet 4');
  expect(modelName('opus')).toBe('Opus');
  expect(modelName('gpt-5.5-codex')).toBe('gpt-5.5-codex');
  expect(modelName('some/other:model')).toBe('some/other:model');
  expect(modelName(null)).toBeNull();
});

test('the line under the title has the model and the effort it knows', () => {
  expect(runsOn(chat({ model: 'claude-opus-5-6', effort: 'high' }))).toBe('Opus 5.6 · high');
  expect(runsOn(chat({ model: 'claude-opus-5-6' }))).toBe('Opus 5.6');
  expect(runsOn(chat({ effort: 'high' }))).toBeNull();
  expect(runsOn(undefined)).toBeNull();
});

test('the current model is marked in the list', () => {
  expect(currentChoice('claude-fable-5-2', MODELS)?.id).toBe('fable');
  expect(currentChoice(null, MODELS)?.id).toBe('default');
  expect(currentChoice('claude-other-1', MODELS)).toBeUndefined();
  const codex = codexChoices([
    { id: 'gpt-a', name: 'A', isDefault: true, efforts: ['low'] },
    { id: 'gpt-b', name: 'B', isDefault: false, efforts: ['low', 'ultra'] },
  ]);
  expect(currentChoice('gpt-b', codex)).toMatchObject({ name: 'B', efforts: ['low', 'ultra'] });
  expect(currentChoice(null, codex)).toBeUndefined();
});

test('a chat is a Codex chat by its login', () => {
  const state = { settings: { accounts: [{ id: 'cx', provider: 'codex' }, { id: 'mine' }] } } as unknown as DashState;
  expect(isCodex(state, chat({ account: 'cx' }))).toBe(true);
  expect(isCodex(state, chat({ account: 'mine' }))).toBe(false);
  expect(isCodex(null, chat({ account: 'cx' }))).toBe(false);
});

test('switching and killing post once, only over a live connection, and keep the error of the server', async () => {
  const sent: [string, object][] = [];
  let outcome: WriteOutcome = { kind: 'ok', reply: { ok: true } };
  const write = async (path: string, body: object) => (sent.push([path, body]), outcome);
  expect(await switchModel(write, 'live', 'claude-one', { model: 'opus' })).toEqual({ ok: true });
  expect(await switchModel(write, 'live', 'claude-one', { effort: 'high' })).toEqual({ ok: true });
  expect(await killChat(write, 'live', 'claude-one')).toEqual({ ok: true });
  expect(sent).toEqual([
    ['claude-model', { session: 'claude-one', model: 'opus' }],
    ['claude-model', { session: 'claude-one', effort: 'high' }],
    ['stop', { session: 'claude-one' }],
  ]);
  expect(await killChat(write, 'offline', 'claude-one')).toMatchObject({ ok: false, reason: 'offline' });
  expect(sent).toHaveLength(3);
  outcome = { kind: 'refused', status: 409, error: 'busy', dropped: true };
  expect(await switchModel(write, 'live', 'claude-one', { model: 'opus' })).toEqual({ ok: false, reason: 'refused', error: 'busy' });
});
