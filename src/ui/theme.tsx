import { color } from './rows/tokens'

export { color, radius, size, space, TOUCH } from './rows/tokens'

export const stateColor = {
  needsYou: color.amber,
  permission: '#ff9152',
  error: color.red,
  limit: '#ad7bf9',
  working: color.cyan,
  background: '#8f9dff',
  idle: '#858993',
  wait: '#aab0bd',
  done: color.green,
  stopped: '#a4a8b3',
}

export const INPUT_MAX_HEIGHT = 154
