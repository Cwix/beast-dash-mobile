import type { KeyValue } from './contract';

export interface Release {
  build: number;
  date: string;
  items: { title: string; text: string }[];
}

export const RELEASES: [Release, ...Release[]] = [
  {
    build: 26122805,
    date: '28 December 2026',
    items: [
      { title: "What's new", text: 'After an update the app says so and lists what changed. The list is always in Settings.' },
      { title: 'Report an answer', text: 'The menu of a chat has "Report last answer" for an answer that is offensive or harmful.' },
      { title: 'Privacy policy', text: 'Settings has a link to it.' },
    ],
  },
  {
    build: 26122803,
    date: '28 December 2026',
    items: [
      { title: 'Connect with a QR code', text: 'Tap "Scan QR code" and point the phone at the code in the dashboard.' },
      { title: 'Questions of a plan', text: 'Open them from the chat of the plan, answer them all and send them in one message.' },
      { title: 'New app icon', text: 'Beast has its eyes on your home screen.' },
      { title: 'Fixes', text: 'The app works on Android 8 again, and Disconnect also removes the phone from the server.' },
    ],
  },
  {
    build: 26122706,
    date: '27 December 2026',
    items: [
      { title: 'Overview', text: 'The first screen shows your machine, limits, chats and plans.' },
      { title: 'Side chat', text: 'Ask something on the side without disturbing the chat you are in.' },
      { title: 'Pictures, videos and files', text: 'Pictures open full screen, videos play in the app, and a file path opens the file.' },
      { title: 'Fixes', text: 'Very long messages no longer freeze the app, and a tap on a notification opens the right chat.' },
    ],
  },
];

export const BUILD = RELEASES[0].build;

const SEEN_KEY = 'news.seen';

export function createNews(kv: KeyValue) {
  const listeners = new Set<() => void>();
  const read = () => {
    if (kv.get(SEEN_KEY) === String(BUILD)) return;
    kv.set(SEEN_KEY, String(BUILD));
    for (const listener of listeners) listener();
  };
  return {
    unread: () => Number(kv.get(SEEN_KEY)) < BUILD,
    read,
    firstRun() {
      if (kv.get(SEEN_KEY) === null) read();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export type News = ReturnType<typeof createNews>;
