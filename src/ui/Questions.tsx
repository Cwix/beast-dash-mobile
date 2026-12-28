import { useEffect, useRef, useState, useSyncExternalStore, type ComponentProps } from 'react'
import { Accessible, BDChrome } from 'app-bdchrome'
import { Keyboard, ScrollView, ScrollViewContent, Text, TextInput, useKeyboardInset, useSafeAreaInsets, View, type TextInputRef } from 'nitro-ui-renderer'
import type { Connection } from '../core/contract'
import { blocksOf } from '../core/markdown'
import { MAX_ANSWER, type Plans } from '../core/plans'
import { Round } from './Composer'
import { KeyboardInset } from './KeyboardInset'
import { Float, IconButton, PillButton, TITLE_INSET, TopItems } from './kit'
import { Notice, planTitle } from './Plans'
import { BlockView } from './rows/Blocks'
import { Press } from './rows/parts'
import { color, INPUT_MAX_HEIGHT, radius, space, TOUCH, type } from './theme'

const LONG_QUESTION = 220

export function Questions({ id, start, connection, plans, actions, onBack, onDone }: {
  id: string
  start?: string
  connection: Connection
  plans: Plans
  actions: ComponentProps<typeof BlockView>['actions']
  onBack: () => void
  onDone: (chat: string | null) => void
}) {
  const safe = useSafeAreaInsets()
  const inset = useKeyboardInset()
  const input = useRef<TextInputRef>(null)
  const link = useSyncExternalStore(connection.subscribe, connection.link)
  const plan = useSyncExternalStore(plans.subscribe, () => plans.detail(id))
  const failed = useSyncExternalStore(plans.subscribe, () => plans.error(id))
  const answered = useSyncExternalStore(plans.subscribe, () => plans.answered(id))
  const chat = useSyncExternalStore(connection.subscribe, () => plans.chatOf(id))
  const waiting = plan?.waiting ?? []
  const [picked, setPicked] = useState(start)
  const [saving, setSaving] = useState(false)
  const question = waiting.find((one) => one.id === picked) ?? waiting.find((one) => !plans.draft(id, one.id).trim()) ?? waiting[0]
  const current = useRef(question?.id)
  const text = useSyncExternalStore(plans.subscribe, () => (question ? plans.draft(id, question.id) : ''))
  const failure = useSyncExternalStore(plans.subscribe, () => (question ? plans.failure(id, question.id) : null))
  const at = question ? waiting.indexOf(question) : 0
  const last = at === waiting.length - 1
  const tooLong = text.trim().length > MAX_ANSWER
  const problem = tooLong ? `An answer can have ${MAX_ANSWER} characters at most` : failure
  const live = link === 'live'
  const blocked = plan?.phases.flatMap((phase) => phase.tasks).filter((task) => question?.blocks.includes(task.id)) ?? []

  useEffect(() => {
    plans.open(id)
    return () => plans.close(id)
  }, [id, plans])

  useEffect(() => {
    current.current = question?.id
    if (!question) return
    setPicked(question.id)
    const draft = plans.draft(id, question.id)
    if (!input.current || input.current.text === draft) return
    BDChrome.finishComposing(input.current)
    input.current.setText(draft)
  }, [id, plans, question?.id])

  const go = (index: number) => {
    BDChrome.haptic('light')
    setPicked(waiting[index]!.id)
  }

  const finish = () => {
    BDChrome.haptic('light')
    void Keyboard.dismiss()
    if (chat) onDone(chat)
  }

  const save = () => {
    void Keyboard.dismiss()
    setSaving(true)
    void plans.save(id).then((result) => {
      setSaving(false)
      BDChrome.haptic(result.ok ? 'success' : 'medium')
      if (result.ok && !plans.detail(id)?.waiting.length) onDone(null)
    })
  }

  return (
    <KeyboardInset edge>
      <ScrollView key={question?.id} layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{ paddingTop: safe.top + TITLE_INSET + space.md, paddingLeft: safe.left + space.xl, paddingRight: safe.right + space.xl, paddingBottom: space.xl, gap: space.lg }}>
          {!plan && !live && <Notice words="No connection to the server" />}
          {!plan && live && !failed && <Notice words="Loading the questions…" busy />}
          {live && !plan && failed && <Notice words={failed} retry={() => void plans.refresh()} />}
          {plan && !question && <Notice words="No open questions" />}
          {plan && question && (
            <>
              <Text {...type.sub} color={color.dim} numberOfLines={1}>{planTitle(plan)}</Text>
              <View layout={{ gap: space.sm }}>
                {blocksOf(question.q).map((block, i) => (
                  <BlockView key={i} id={`question:${question.id}:${i}`} block={block} actions={actions} fontSize={question.q.length > LONG_QUESTION ? type.rowTitle.fontSize : type.headline.fontSize} />
                ))}
              </View>
              {question.detail ? (
                <View layout={{ gap: space.sm }}>
                  {blocksOf(question.detail).map((block, i) => <BlockView key={i} id={`detail:${question.id}:${i}`} block={block} actions={actions} tint={color.muted} />)}
                </View>
              ) : null}
              {blocked.length > 0 && (
                <View layout={{ gap: space.xs, paddingTop: space.sm }}>
                  <Text {...type.caption} color={color.dim}>Waits for your answer</Text>
                  {blocked.map((task) => <Text key={task.id} {...type.sub} color={color.muted}>{`${task.id} · ${task.title}`}</Text>)}
                </View>
              )}
            </>
          )}
        </ScrollViewContent>
      </ScrollView>
      {question && (
        <View layout={{ paddingLeft: safe.left + space.md, paddingRight: safe.right + space.md, paddingBottom: space.sm, gap: space.sm }}>
          {problem ? <Text {...type.sub} color={color.red} layout={{ paddingHorizontal: space.md }}>{problem}</Text> : null}
          <Float shape="composer" layout={{ padding: space.xs, flexDirection: 'row', alignItems: 'flex-end' }}>
            {waiting.length > 1 && <Round icon="arrow-left" label="Previous question" tint={at > 0 ? color.muted : color.off} fill="transparent" disabled={at === 0} onTap={() => go(at - 1)} />}
            <TextInput
              ref={input}
              multiline
              placeholder="Your answer"
              defaultValue={text}
              onTextChanged={(change) => {
                if (current.current) plans.setDraft(id, current.current, change.text)
              }}
              style={{ background: 'transparent' }}
              layout={{ flex: 1, height: undefined, minHeight: TOUCH, maxHeight: INPUT_MAX_HEIGHT, paddingHorizontal: space.md, paddingVertical: (TOUCH - type.field.lineHeight) / 2 }}
            />
            {!last && <Round icon="arrow-right" label={text.trim() ? 'Next question' : 'Skip this question'} tint={text.trim() ? color.onPrimary : color.muted} fill={text.trim() ? color.primary : color.panel} disabled={tooLong} onTap={() => go(at + 1)} />}
            {last && chat !== null && <Round icon="check" label="Go to the chat" tint={answered > 0 ? color.onPrimary : color.off} fill={answered > 0 ? color.primary : color.panel} disabled={answered === 0 || tooLong} onTap={finish} />}
          </Float>
          {chat === null && answered > 0 && <PillButton title={answered === 1 ? 'Save 1 answer' : `Save ${answered} answers`} kind="primary" size={44} busy={saving && 'Saving…'} disabled={!live} onPress={save} />}
          {inset === 0 && <Text {...type.sub} color={color.dim} textAlign="center">{chat === null ? 'No chat works on this plan. The answers go into the plan.' : 'Nothing is sent yet. All answers go with your next message.'}</Text>}
        </View>
      )}
      <TopItems screen="other">
        <IconButton icon="back" label="Back" onPress={onBack} />
        {question && (
          <Accessible label={`Question ${at + 1} of ${waiting.length}, ${answered} answered`} role="text" layout={{ flex: 1 }}>
            <View layout={{ height: TOUCH, justifyContent: 'center', gap: 6, paddingHorizontal: space.sm }}>
              <Text {...type.caption} color={color.muted} numberOfLines={1} iosRenderer="core-text">{`Question ${at + 1} of ${waiting.length}`}</Text>
              <View layout={{ flexDirection: 'row', gap: space.xs }}>
                {waiting.map((one, i) => (
                  <Press key={one.id} onTap={() => go(i)} layout={{ flex: 1, height: 12, justifyContent: 'center' }}>
                    <View style={{ background: i === at ? color.text : plans.draft(id, one.id).trim() ? color.green : color.line2, cornerRadius: radius.pill }} layout={{ height: 4 }} />
                  </Press>
                ))}
              </View>
            </View>
          </Accessible>
        )}
      </TopItems>
    </KeyboardInset>
  )
}
