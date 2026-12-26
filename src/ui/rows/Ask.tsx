import { useState, type ReactNode } from 'react'
import { ScrollView, ScrollViewContent, TextInput, View } from 'nitro-ui-renderer'
import { answersInstantly, answersOf, answersReady, piecesOf, togglePick, type AskDraft, type Pick } from '../../core/ask'
import type { AnswerResult, Answers, AskRow, Decision, PermissionAsk, PlanAsk, Question, QuestionAsk } from '../../core/contract'
import { blocksOf } from '../../core/markdown'
import type { RowActions } from './actions'
import { BlockView } from './Blocks'
import { Label, Panel, Press, Rich } from './parts'
import { color, radius, size, space, TOUCH } from './tokens'

export type AskActions = {
  draft(rid: string): AskDraft
  setDraft(rid: string, draft: AskDraft): void
  answer(rid: string, decision: Decision, answers?: Answers, message?: string): Promise<AnswerResult>
  openInBrowser(): void
}

type Reply = (decision: Decision, answers?: Answers, message?: string) => void
type CardProps = { draft: AskDraft; change: (draft: AskDraft) => void; reply: Reply; off: boolean }

const LONG_LINES = 14
const LONG_TEXT = 700
const LONG_HEIGHT = 260

const titles = { permission: 'Permission', question: 'Question', plan: 'Plan ready', secret: 'Secret needed', problem: 'Problem' }
const tints = { permission: color.amber, question: color.accent, plan: color.accent, secret: color.amber, problem: color.red }

function Action({ title, primary, off, onTap }: { title: string; primary?: boolean; off?: boolean; onTap: () => void }) {
  return (
    <Press
      onTap={off ? undefined : onTap}
      style={{ background: primary ? color.text : color.panel2, cornerRadius: radius.md, opacity: off ? 0.4 : 1 }}
      layout={{ flex: 1, minHeight: TOUCH, paddingHorizontal: space.md, justifyContent: 'center', alignItems: 'center' }}
    >
      <Label fontSize={size.md} tint={primary ? color.bg : color.text} weight="semibold">{title}</Label>
    </Press>
  )
}

const Actions = ({ children }: { children: ReactNode }) => <View layout={{ flexDirection: 'row', gap: space.sm }}>{children}</View>

function Field({ placeholder, value, onText }: { placeholder: string; value: string; onText: (text: string) => void }) {
  return (
    <TextInput
      multiline
      placeholder={placeholder}
      defaultValue={value}
      onTextChanged={change => onText(change.text)}
      style={{ background: color.fill, cornerRadius: radius.md }}
      layout={{ height: 64, paddingHorizontal: space.md, paddingVertical: space.sm }}
    />
  )
}

function Command({ text }: { text: string }) {
  const lines = text.split('\n').length
  const pieces = (
    <View layout={{ paddingHorizontal: space.md, paddingVertical: space.sm }}>
      {piecesOf(text).map((piece, i) => <Rich key={i} runs={[{ text: piece, code: true }]} fontSize={size.sm} />)}
    </View>
  )
  if (lines <= LONG_LINES && text.length <= LONG_TEXT) return <Panel>{pieces}</Panel>
  return (
    <View layout={{ gap: space.xs }}>
      <Panel>
        <ScrollView isNestedScrollingEnabled layout={{ flex: 0, height: LONG_HEIGHT }}>
          <ScrollViewContent>{pieces}</ScrollViewContent>
        </ScrollView>
      </Panel>
      <Label fontSize={size.xs}>{`${lines} lines, ${text.length} characters. Scroll to read all of it.`}</Label>
    </View>
  )
}

function Permission({ ask, draft, change, reply, off }: CardProps & { ask: PermissionAsk }) {
  return (
    <>
      <Label fontSize={size.md} tint={color.text} weight="medium">{`Allow ${ask.tool}?`}</Label>
      {ask.reason ? <Label tint={color.muted}>{ask.reason}</Label> : null}
      <Command text={ask.what} />
      <Field placeholder="Message with Deny (optional)" value={draft.note} onText={note => change({ ...draft, note })} />
      <Actions>
        <Action title="Deny" off={off} onTap={() => reply('deny', undefined, draft.note)} />
        <Action title="Allow" primary off={off} onTap={() => reply('allow')} />
      </Actions>
    </>
  )
}

function Plan({ ask, draft, change, reply, off, actions }: CardProps & { ask: PlanAsk; actions: RowActions }) {
  return (
    <>
      <View layout={{ gap: space.sm }}>
        {ask.plan ? null : <Label>The plan shows here once the chat is live</Label>}
        {blocksOf(ask.plan).map((block, i) => <BlockView key={i} id={`${ask.rid}:${i}`} block={block} actions={actions} />)}
      </View>
      <Field placeholder="What to change (optional)" value={draft.note} onText={note => change({ ...draft, note })} />
      <Actions>
        <Action title="Keep planning" off={off} onTap={() => reply('deny', undefined, draft.note)} />
        <Action title="Approve and start" primary off={off} onTap={() => reply('allow')} />
      </Actions>
    </>
  )
}

function Options({ question, pick, off, onPick, onOther }: { question: Question; pick: Pick | undefined; off: boolean; onPick: (label: string) => void; onOther: (text: string) => void }) {
  return (
    <View layout={{ gap: space.sm }}>
      {question.header ? <Label fontSize={size.xs}>{question.header}</Label> : null}
      <Label fontSize={size.md} tint={color.text} weight="medium">{question.question}</Label>
      {question.multiSelect ? <Label fontSize={size.xs}>Choose one or more</Label> : null}
      {question.options.map(({ label, description }) => {
        const chosen = pick?.picked.includes(label) ?? false
        return (
          <Press
            key={label}
            onTap={off ? undefined : () => onPick(label)}
            style={{ background: color.fill, borderColor: chosen ? color.accent : color.line, cornerRadius: radius.md, opacity: off ? 0.4 : 1 }}
            layout={{ minHeight: TOUCH, paddingHorizontal: space.md, paddingVertical: space.sm, gap: space.xs, borderWidth: 1, justifyContent: 'center' }}
          >
            <Label fontSize={size.md} tint={chosen ? color.accent : color.text} weight="medium">{chosen ? `✓ ${label}` : label}</Label>
            {description ? <Label tint={color.muted}>{description}</Label> : null}
          </Press>
        )
      })}
      <Field placeholder="Your own answer" value={pick?.other ?? ''} onText={onOther} />
    </View>
  )
}

function Questions({ ask, draft, change, reply, off }: CardProps & { ask: QuestionAsk }) {
  const { questions } = ask
  const withPick = (at: number, pick: Pick) => questions.map((_, i) => (i === at ? pick : draft.picks[i] ?? { picked: [], other: '' }))
  const answers = answersOf(questions, draft.picks)
  const choose = (question: Question, at: number, label: string) => {
    const picks = withPick(at, togglePick(question, draft.picks[at], label))
    change({ ...draft, picks })
    if (answersInstantly(questions) && !picks[at]?.other.trim() && picks[at]?.picked.length) reply('allow', answersOf(questions, picks))
  }
  return (
    <>
      {questions.map((question, i) => (
        <Options
          key={i}
          question={question}
          pick={draft.picks[i]}
          off={off}
          onPick={label => choose(question, i, label)}
          onOther={other => change({ ...draft, picks: withPick(i, { picked: draft.picks[i]?.picked ?? [], other }) })}
        />
      ))}
      <Actions>
        <Action title="Skip" off={off} onTap={() => reply('deny')} />
        <Action title={questions.length > 1 ? 'Send answers' : 'Send answer'} primary off={off || !answersReady(questions, answers)} onTap={() => reply('allow', answers)} />
      </Actions>
    </>
  )
}

function Card({ data: { ask, enabled }, asks, actions }: { data: AskRow; asks: AskActions; actions: RowActions }) {
  const [draft, setDraft] = useState(() => asks.draft(ask.rid))
  const [closed, setClosed] = useState(false)
  const [note, setNote] = useState('')

  const change = (next: AskDraft) => {
    setDraft(next)
    asks.setDraft(ask.rid, next)
  }
  const reply: Reply = async (decision, answers, message) => {
    setClosed(true)
    setNote('Sending…')
    const result = await asks.answer(ask.rid, decision, answers, message)
    setClosed(result.ok || result.reason === 'already-answered' || result.reason === 'gone')
    setNote(result.ok ? 'Answered' : result.error)
  }
  const card = { draft, change, reply, off: !enabled || closed }

  return (
    <View style={{ background: color.card, borderColor: tints[ask.kind], cornerRadius: radius.lg }} layout={{ padding: space.md, gap: space.md, borderWidth: 1 }}>
      <Label fontSize={size.xs} tint={tints[ask.kind]} weight="semibold">{titles[ask.kind]}</Label>
      {ask.kind === 'permission' ? <Permission ask={ask} {...card} /> : null}
      {ask.kind === 'plan' ? <Plan ask={ask} actions={actions} {...card} /> : null}
      {ask.kind === 'question' ? <Questions ask={ask} {...card} /> : null}
      {ask.kind === 'secret' || ask.kind === 'problem' ? (
        <>
          <Label fontSize={size.md} tint={color.text}>{ask.what}</Label>
          <Actions>
            <Action title="Open in browser" onTap={asks.openInBrowser} />
          </Actions>
        </>
      ) : null}
      {note ? <Label tint={color.muted}>{note}</Label> : null}
    </View>
  )
}

export function Ask(props: { data: AskRow; asks: AskActions; actions: RowActions }) {
  return <Card key={JSON.stringify(props.data.ask)} {...props} />
}
