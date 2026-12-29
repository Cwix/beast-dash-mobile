import { useContext, useSyncExternalStore } from 'react'
import { Accessible, BDChrome, Spinner } from 'app-bdchrome'
import { View } from 'nitro-ui-renderer'
import { RoundButton } from './kit'
import { FilesContext } from './rows/parts'
import { color, TOUCH } from './rows/tokens'

export function useSave(path: string) {
  const { saves } = useContext(FilesContext)
  const now = useSyncExternalStore(saves.subscribe, () => saves.of(path))
  const start = () => {
    BDChrome.haptic('light')
    void saves.start(path)
  }
  return { now, start }
}

export function SaveButton({ path, name, fill }: { path: string; name: string; fill?: string }) {
  const { now, start } = useSave(path)
  if (now?.state === 'saving') {
    return (
      <Accessible label={`Downloading ${name}, ${now.pct} %`} role="image">
        <View layout={{ width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' }}>
          <Spinner color={color.dim} size={20} lineWidth={2} animating />
        </View>
      </Accessible>
    )
  }
  if (now?.state === 'saved') return <RoundButton icon="check" label={`Saved ${name}`} tint={color.green} fill={fill} onPress={start} />
  return <RoundButton icon="download" label={`Download ${name}`} tint={now ? color.red : color.text} fill={fill} onPress={start} />
}
