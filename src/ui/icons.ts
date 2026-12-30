import agent from '../assets/icons/agent.svg'
import alert from '../assets/icons/alert.svg'
import arrowDown from '../assets/icons/arrow-down.svg'
import arrowLeft from '../assets/icons/arrow-left.svg'
import arrowRight from '../assets/icons/arrow-right.svg'
import arrowUp from '../assets/icons/arrow-up.svg'
import back from '../assets/icons/back.svg'
import bellOff from '../assets/icons/bell-off.svg'
import bell from '../assets/icons/bell.svg'
import brain from '../assets/icons/brain.svg'
import camera from '../assets/icons/camera.svg'
import chat from '../assets/icons/chat.svg'
import check from '../assets/icons/check.svg'
import chevronDown from '../assets/icons/chevron-down.svg'
import chevronRight from '../assets/icons/chevron-right.svg'
import chevronUp from '../assets/icons/chevron-up.svg'
import chip from '../assets/icons/chip.svg'
import claude from '../assets/icons/claude.svg'
import clip from '../assets/icons/clip.svg'
import clock from '../assets/icons/clock.svg'
import copy from '../assets/icons/copy.svg'
import dots from '../assets/icons/dots.svg'
import download from '../assets/icons/download.svg'
import ext from '../assets/icons/ext.svg'
import file from '../assets/icons/file.svg'
import folder from '../assets/icons/folder.svg'
import gauge from '../assets/icons/gauge.svg'
import github from '../assets/icons/github.svg'
import gitlab from '../assets/icons/gitlab.svg'
import globe from '../assets/icons/globe.svg'
import key from '../assets/icons/key.svg'
import link from '../assets/icons/link.svg'
import lock from '../assets/icons/lock.svg'
import mic from '../assets/icons/mic.svg'
import openai from '../assets/icons/openai.svg'
import paste from '../assets/icons/paste.svg'
import pencil from '../assets/icons/pencil.svg'
import photo from '../assets/icons/photo.svg'
import plan from '../assets/icons/plan.svg'
import play from '../assets/icons/play.svg'
import plus from '../assets/icons/plus.svg'
import power from '../assets/icons/power.svg'
import read from '../assets/icons/read.svg'
import refresh from '../assets/icons/refresh.svg'
import search from '../assets/icons/search.svg'
import share from '../assets/icons/share.svg'
import shield from '../assets/icons/shield.svg'
import sideChat from '../assets/icons/side-chat.svg'
import sliders from '../assets/icons/sliders.svg'
import stop from '../assets/icons/stop.svg'
import terminal from '../assets/icons/terminal.svg'
import tool from '../assets/icons/tool.svg'
import wifiOff from '../assets/icons/wifi-off.svg'
import x from '../assets/icons/x.svg'

export const icons = {
  back,
  'arrow-left': arrowLeft,
  'arrow-right': arrowRight,
  'chevron-right': chevronRight,
  'chevron-down': chevronDown,
  'chevron-up': chevronUp,
  plus,
  x,
  dots,
  sliders,
  'arrow-up': arrowUp,
  'arrow-down': arrowDown,
  play,
  stop,
  mic,
  clip,
  photo,
  camera,
  file,
  read,
  copy,
  ext,
  paste,
  pencil,
  check,
  alert,
  shield,
  chat,
  terminal,
  search,
  agent,
  globe,
  tool,
  bell,
  'bell-off': bellOff,
  power,
  'wifi-off': wifiOff,
  clock,
  key,
  refresh,
  plan,
  lock,
  folder,
  download,
  gauge,
  chip,
  brain,
  'side-chat': sideChat,
  claude,
  openai,
  github,
  gitlab,
  link,
  share,
}

export type IconName = keyof typeof icons
