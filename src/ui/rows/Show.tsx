import { useContext, useEffect, useRef, useState } from 'react'
import { ShowPage } from 'app-bdchrome'
import { Text, useViewSize, View } from 'nitro-ui-renderer'
import type { ShowBlock } from '../../core/contract'
import { fitShow, MissingShow, showHeight } from '../../core/shows'
import { FilesContext, Press } from './parts'
import { color, space, type } from './tokens'

const HEIGHTS = 200
const PHONE = 360
const RELOADS = 2
const CALM = 60_000

const heights = new Map<string, number>()

function keepHeight(key: string, height: number) {
  heights.set(key, height)
  if (heights.size > HEIGHTS) heights.delete(heights.keys().next().value!)
}

type Loaded = { html?: string; failed?: 'missing' | 'lost' }

export function Show({ block }: { block: ShowBlock }) {
  const { id, title } = block
  const files = useContext(FilesContext)
  const { ref, size } = useViewSize()
  const width = Math.round(size?.width ?? PHONE)
  const key = `${id}:${width}`
  const [measured, setMeasured] = useState<number>()
  const height = measured ?? heights.get(key) ?? showHeight(block.heights, width)
  const [{ html, failed }, setLoaded] = useState<Loaded>({})
  const [turn, setTurn] = useState(0)
  const losses = useRef({ count: 0, at: 0 })
  useEffect(() => {
    let open = true
    files.page(id).then(
      (page) => { if (open) setLoaded({ html: page }) },
      (error: Error) => { if (open) setLoaded({ failed: error instanceof MissingShow ? 'missing' : 'lost' }) },
    )
    return () => {
      open = false
    }
  }, [files, id, turn])
  const again = () => {
    losses.current = { count: 0, at: 0 }
    setLoaded({})
    setTurn(turn + 1)
  }
  const onGone = () => {
    const at = Date.now()
    const count = at - losses.current.at > CALM ? 1 : losses.current.count + 1
    losses.current = { count, at }
    if (count > RELOADS) setLoaded({ failed: 'lost' })
    else setTurn(turn + 1)
  }
  if (failed) {
    return (
      <Press onTap={failed === 'lost' ? again : undefined} layout={{ gap: 2, paddingVertical: space.xs }}>
        <Text {...type.headline} color={color.text}>{title || 'Chart'}</Text>
        <Text {...type.sub} color={color.dim}>{failed === 'missing' ? 'This chart is no longer kept' : 'The chart did not load. Tap to try again.'}</Text>
      </Press>
    )
  }
  return (
    <View ref={ref} layout={{ width: '100%', height }}>
      {html ? (
        <ShowPage
          key={turn}
          html={html}
          onHeight={(next) => {
            const fitted = fitShow(next)
            keepHeight(key, fitted)
            setMeasured(fitted)
          }}
          onGone={onGone}
          layout={{ flex: 1 }}
        />
      ) : null}
    </View>
  )
}
