import { useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { List, ListDataSource, Text, TextInput, useKeyboardInset, View, type ListRenderers } from 'nitro-ui-renderer'
import type { Connection, Project } from '../core/contract'
import { findProjects, loginFor, loginName, projectName, projectsInOrder, type NewChat as Creator } from '../core/newchat'
import { Tap } from './Attachments'
import { color } from './theme'

type Choice = { label: string; selected: boolean; pick: () => void }
type Rows = { project: Choice }

const renderers: ListRenderers<Rows> = {
  project: ({ item }) => (
    <View layout={{ paddingHorizontal: 12, paddingVertical: 3 }}>
      <Tap label={item.data.label} color={item.data.selected ? color.accent : color.text} onPress={item.data.pick} />
    </View>
  ),
}

const createSource = () =>
  new ListDataSource<Rows>({
    isContentEqualByType: {
      project: (before, after) => before.data.label === after.data.label && before.data.selected === after.data.selected,
    },
  })

export function NewChat({ connection, creator, onOpen }: { connection: Connection; creator: Creator; onOpen: (name: string) => void }) {
  const state = useSyncExternalStore(connection.subscribe, connection.state)
  const link = useSyncExternalStore(connection.subscribe, connection.link)
  const inset = useKeyboardInset()
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<string | null | undefined>(undefined)
  const [login, setLogin] = useState(creator.chosenLogin)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [source] = useState(createSource)

  const devRoot = state?.host.devRoot ?? ''
  const projects = projectsInOrder(state?.projects ?? [], state?.runtime.sessions ?? [], creator.recent())
  const project: Project | null = picked === null ? null : projects.find((p) => p.id === picked) ?? projects[0] ?? null
  const choice = state ? loginFor(state, project?.path ?? devRoot, login) : null

  useLayoutEffect(() => {
    const found = findProjects(projects, query, devRoot).map((p) => ({
      type: 'project' as const,
      key: p.id,
      data: {
        label: [projectName(p, projects, devRoot), p.org].filter(Boolean).join(' · '),
        selected: p.id === project?.id,
        pick: () => setPicked(p.id),
      },
    }))
    const none = { type: 'project' as const, key: '', data: { label: 'No project', selected: !project, pick: () => setPicked(null) } }
    source.replaceData(query.trim() ? found : [...found, none])
  })

  const start = () => {
    if (!choice || busy) return
    setBusy(true)
    setError(null)
    creator.create(project, choice.account).then((created) => {
      setBusy(false)
      if (created.ok) onOpen(created.name)
      else setError(created.error)
    })
  }

  return (
    <View style={{ background: color.bg }} layout={{ flex: 1, paddingBottom: inset }}>
      <View layout={{ padding: 12, gap: 8 }}>
        <TextInput
          multiline
          placeholder="First message (optional)"
          defaultValue={creator.draft()}
          onTextChanged={(change) => creator.setDraft(change.text)}
          style={{ background: color.fill, cornerRadius: 10 }}
          layout={{ height: 96 }}
        />
        <TextInput
          placeholder="Find a project…"
          onTextChanged={(change) => setQuery(change.text)}
          style={{ background: color.fill, cornerRadius: 10 }}
          layout={{ height: 44 }}
        />
      </View>
      <List dataSource={source} renderers={renderers} layout={{ flex: 1 }} />
      <View layout={{ padding: 12, gap: 8 }}>
        {state && choice && (state.host.accounts?.length ?? 0) > 1 && (
          <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {choice.allowed.map((account) => (
              <Tap
                key={account}
                label={loginName(state, account)}
                color={account === choice.account ? color.accent : color.dim}
                onPress={() => {
                  creator.chooseLogin(account)
                  setLogin(account)
                }}
              />
            ))}
          </View>
        )}
        {(error !== null || creator.unconfirmed()) && (
          <Text color={color.red} fontSize={13}>{error ?? 'Not confirmed. Check the list before you send again.'}</Text>
        )}
        {link !== 'live' && <Text color={color.dim} fontSize={13}>Waiting for the server…</Text>}
        <Tap
          label={busy ? 'Opening…' : creator.unconfirmed() ? 'Send again' : `Start in ${project ? projectName(project, projects, devRoot) : 'no project'}`}
          color={link === 'live' && !busy ? color.accent : color.dim}
          onPress={start}
        />
      </View>
    </View>
  )
}
