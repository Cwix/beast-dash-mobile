import { useWindowScene, type WindowScene } from 'nitro-ui-renderer'
import { useLayoutEffect } from 'react'

let taken: WindowScene | null = null

export function useLinks(receive: (url: string) => void) {
  const scene = useWindowScene()

  useLayoutEffect(() => {
    const subscription = scene.addOnOpenURLListener(receive)
    if (taken !== scene) {
      taken = scene
      for (const url of scene.initialURLs) receive(url)
    }
    return () => subscription.remove()
  }, [scene, receive])
}
