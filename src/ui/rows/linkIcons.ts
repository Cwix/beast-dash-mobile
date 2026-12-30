import { createContext, useContext, useEffect, useSyncExternalStore } from 'react'
import type { RichTextRun } from 'app-bdtext'
import { processColor } from 'nitro-ui-renderer'
import type { Image } from 'nitro-ui-renderer/hybrids'
import type { Run } from '../../core/contract'
import { createImages, NO_IMAGES, type Images } from '../../core/siteIcons'
import { icons } from '../icons'
import { pullColor, usePullStates } from '../pulls'
import { color } from './tokens'

type Mark = Exclude<NonNullable<Run['icon']>, 'site'>

const marks = createImages(async (name) => icons[name as Mark].loadImage())

export const SiteIconsContext = createContext<Images<Image>>(NO_IMAGES)

function useImages(images: Images<Image>, names: string[]) {
  const wanted = names.join(' ')
  const ready = useSyncExternalStore(images.subscribe, () => names.filter((name) => images.get(name)).join(' '))
  useEffect(() => {
    for (const name of wanted.split(' ')) if (name) images.ask(name)
  }, [images, wanted])
  return new Map(ready.split(' ').map((name) => [name, images.get(name)]))
}

const siteOf = ({ icon, host, typing }: Run) => (icon === 'site' && !typing ? host : undefined)

const markOf = ({ icon }: Run): Mark => (!icon || icon === 'site' ? 'globe' : icon)

export const textRun = ({ raw, host, pull, typing, icon, ...run }: Run): RichTextRun => run

export function useLinkIcons(runs: Run[]): RichTextRun[] {
  const linked = runs.filter((run) => run.icon)
  const bundled = useImages(marks, [...new Set(linked.map(markOf))])
  const sites = useImages(useContext(SiteIconsContext), [...new Set(linked.flatMap((run) => siteOf(run) ?? []))])
  const pulls = usePullStates([...new Set(linked.flatMap((run) => run.pull ?? []))], [...new Set(linked.flatMap((run) => (run.pull && !run.typing ? run.pull : [])))])
  return runs.map((run) => {
    if (!run.icon) return textRun(run)
    const site = siteOf(run)
    const image = site && sites.get(site)
    const state = run.pull && pulls.get(run.pull)
    return { ...textRun(run), icon: image ? { image } : { image: bundled.get(markOf(run)), color: processColor(state ? pullColor[state] : color.accent2) as number } }
  })
}
