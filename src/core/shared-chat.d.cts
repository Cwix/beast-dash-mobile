declare namespace SHARED_CHAT {
  type ToolCat = 'cmd' | 'read' | 'edit' | 'search' | 'agent' | 'web' | 'other';

  interface ToolCall {
    name?: string | null;
    what?: string | null;
    desc?: string | null;
    cmd?: string | null;
    file?: string | null;
    pattern?: string | null;
    query?: string | null;
    url?: string | null;
    sub?: string | null;
    count?: number | null;
    lines?: number | null;
    bg?: boolean;
    created?: boolean;
    image?: boolean;
  }

  interface ToolLook<T extends ToolCall = ToolCall> {
    icon: string;
    label: string;
    sub: string;
    meta: string;
    cat: ToolCat;
    tag: string | null;
    title: string;
    diff: T | null;
  }
}

declare const SHARED_CHAT: {
  toolLook<T extends SHARED_CHAT.ToolCall>(t: T): SHARED_CHAT.ToolLook<T>;
  modelName(id: unknown): string | null;
  applyOps<T extends object>(state: T, ops: unknown): T;
  visibleText(text: string): string;
  commandOf(tool: string, input: Record<string, unknown>): string;
  showsWhole(tool: string, input: Record<string, unknown> | null | undefined): boolean;
  changeText(change: unknown): string;
  networkText(input: Record<string, unknown>): string;
  wantOf(tool: string, input: Record<string, unknown> | null | undefined): string;
  eventText(text: string): string;
  fitShow(height: number): number;
  showOf(src: string): { id: string; heights: number[] } | null;
  showHeight(heights: number[], width: number): number;
};

export = SHARED_CHAT;
