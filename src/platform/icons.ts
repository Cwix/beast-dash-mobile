import { BDMedia } from 'app-bdmedia'
import { ImageFactory } from 'nitro-ui-renderer/hybrids'
import type { IconRenderer } from '../core/icons'

export function iconRenderer() {
  const media = new BDMedia()
  return {
    render: (bytes, svg, size) => media.renderIcon(bytes, svg, size),
    decode: (png) => ImageFactory.loadFromEncodedImageDataAsync(png),
  } satisfies IconRenderer
}
