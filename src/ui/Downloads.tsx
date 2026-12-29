import { useContext, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Accessible } from 'app-bdchrome'
import { List, ListDataSource, TapGestureRecognizer, Text, useSafeAreaInsets, View, type ListRenderers } from 'nitro-ui-renderer'
import type { Api } from '../core/api'
import type { Connection, TreeEntry } from '../core/contract'
import { newestFirst } from '../core/files'
import { isPicture, isVideo } from '../core/pictures'
import { sizeOf } from './Attachments'
import { ageText, sameItem } from './Chats'
import { Icon, IconButton, TITLE_INSET, TopItems, useRowFill } from './kit'
import { Notice, type NoticeData } from './Plans'
import { FilesContext } from './rows/parts'
import { SaveButton, useSave } from './SaveButton'
import { color, radius, space, type } from './theme'

const PICTURES_AROUND = 20

type EntryData = {
  name: string
  path: string
  icon: 'folder' | 'photo' | 'play' | 'file'
  detail: string
  first: boolean
  last: boolean
  open: () => void
}

type Items = { title: { name: string }; notice: NoticeData; entry: EntryData }

function EntryRow({ name, path, icon, detail, first, last, open }: EntryData) {
  const tap = useMemo(() => new TapGestureRecognizer(), [])
  const { fill, holds } = useRowFill()
  const { now } = useSave(path)
  tap.onTap = () => open()
  const corners = {
    cornerRadius: first || last ? radius.card : 0,
    maskedCorners: first === last ? undefined : first ? ['topLeft' as const, 'topRight' as const] : ['bottomLeft' as const, 'bottomRight' as const],
  }
  const line = now?.state === 'saving' ? `Downloading ${now.pct} %` : now?.state === 'failed' ? "Couldn't download, try again" : detail
  return (
    <View layout={{ paddingHorizontal: space.md }}>
      <View style={{ background: fill ?? color.surface, ...corners }} layout={{ flexDirection: 'row', alignItems: 'center', overflow: 'hidden' }}>
        <View
          isUserInteractionEnabled={false}
          style={{ borderColor: color.line, cornerRadius: radius.card }}
          layout={{ position: 'absolute', left: 0, right: 0, top: first ? 0 : -radius.card, bottom: last ? 0 : -radius.card, borderWidth: 1 }}
        />
        <Accessible label={`${name}, ${line}`} role="button" ripple={color.ripple} style={corners} layout={{ flex: 1 }}>
          <View gestureRecognizers={[tap, ...holds]} layout={{ minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: 14, paddingVertical: space.sm }}>
            <Icon name={icon} size={20} color={color.muted} />
            <View layout={{ flex: 1, gap: 2 }}>
              <Text {...type.body} color={color.text} numberOfLines={1} iosRenderer="core-text">{name}</Text>
              <Text {...type.sub} color={now?.state === 'failed' ? color.red : color.dim} numberOfLines={1} iosRenderer="core-text">{line}</Text>
            </View>
          </View>
        </Accessible>
        <View layout={{ paddingRight: space.sm }}>
          {icon === 'folder' ? (
            <View layout={{ paddingRight: space.sm }}>
              <Icon name="chevron-right" size={16} color={color.dim} />
            </View>
          ) : (
            <SaveButton path={path} name={name} />
          )}
        </View>
        {!last && <View style={{ background: color.line }} layout={{ position: 'absolute', left: 14, right: 0, bottom: 0, height: 1 }} />}
      </View>
    </View>
  )
}

const renderers: ListRenderers<Items> = {
  title: ({ item }) => (
    <Accessible label={item.data.name} role="header">
      <View layout={{ paddingHorizontal: space.lg, paddingBottom: space.md }}>
        <Text {...type.display} color={color.text} numberOfLines={2}>{item.data.name}</Text>
      </View>
    </Accessible>
  ),
  notice: ({ item }) => <Notice {...item.data} />,
  entry: ({ item }) => <EntryRow {...item.data} />,
}

const createSource = () => new ListDataSource<Items>({ isContentEqualByType: { title: sameItem, notice: sameItem, entry: sameItem } })

export function Downloads({ path, connection, api, onFolder, onFile, onBack }: {
  path: string
  connection: Connection
  api: Pick<Api, 'tree'>
  onFolder: (path: string) => void
  onFile: (path: string) => void
  onBack: () => void
}) {
  const safe = useSafeAreaInsets()
  const files = useContext(FilesContext)
  const home = useSyncExternalStore(connection.subscribe, () => connection.state()?.host.home)
  const live = useSyncExternalStore(connection.subscribe, () => connection.link() === 'live')
  const [source] = useState(createSource)
  const [entries, setEntries] = useState<TreeEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let current = true
    api.tree('_downloads', path).then((reply) => {
      if (!current) return
      setRefreshing(false)
      setError(reply.ok ? null : reply.error)
      if (reply.ok) setEntries(newestFirst(reply.data.entries))
    })
    return () => {
      current = false
    }
  }, [api, path, live, attempt])

  const retry = () => {
    setError(null)
    setAttempt(attempt + 1)
  }

  useLayoutEffect(() => {
    const now = Date.now()
    const full = (entry: TreeEntry) => `${home}/Downloads/${entry.path}`
    const pictures = (entries ?? []).filter((entry) => entry.type === 'file' && isPicture(entry.name))
    const open = (entry: TreeEntry) => {
      if (entry.type === 'dir') return onFolder(entry.path)
      if (isVideo(entry.name)) return files.play(full(entry))
      if (!isPicture(entry.name)) return onFile(full(entry))
      const at = pictures.indexOf(entry)
      const from = Math.max(0, at - PICTURES_AROUND)
      files.show(pictures.slice(from, at + PICTURES_AROUND + 1).map((one) => ({ path: full(one) })), at - from)
    }
    const notice: NoticeData | null = error
      ? { words: error, retry }
      : entries === null || !home
        ? { words: 'Loading', busy: true }
        : entries.length === 0
          ? { words: path ? 'This folder is empty' : 'Nothing in Downloads on the server' }
          : null
    source.replaceData([
      { key: 'title', type: 'title', data: { name: path.slice(path.lastIndexOf('/') + 1) || 'Downloads' } },
      ...(notice ? [{ key: 'notice', type: 'notice' as const, data: notice }] : []),
      ...(home ? (entries ?? []) : []).map((entry, i, all) => ({
        key: `entry:${entry.path}`,
        type: 'entry' as const,
        data: {
          name: entry.name,
          path: full(entry),
          icon: entry.type === 'dir' ? ('folder' as const) : isPicture(entry.name) ? ('photo' as const) : isVideo(entry.name) ? ('play' as const) : ('file' as const),
          detail: [entry.type === 'dir' ? 'Folder' : sizeOf(entry.size ?? 0), entry.mtime ? `${ageText(entry.mtime, now)} ago` : ''].filter(Boolean).join(' · '),
          first: i === 0,
          last: i === all.length - 1,
          open: () => open(entry),
        },
      })),
    ])
  }, [entries, error, home, files, path])

  return (
    <View style={{ background: color.bg }} layout={{ flex: 1 }}>
      <List
        dataSource={source}
        renderers={renderers}
        refreshControl={{
          refreshing,
          progressViewOffset: safe.top + TITLE_INSET,
          onRefresh: () => {
            setRefreshing(true)
            setAttempt(attempt + 1)
          },
        }}
        contentPadding={{ top: safe.top + TITLE_INSET, bottom: safe.bottom + space.xl, left: safe.left, right: safe.right }}
        layout={{ flex: 1 }}
      />
      <TopItems>
        <IconButton icon="back" label="Back" onPress={onBack} />
      </TopItems>
    </View>
  )
}
