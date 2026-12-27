import type { Stats, StatsHistory } from './contract';

export const HISTORY = 180;

export function withSample(history: StatsHistory, { ts, cpu, mem, gpu, net }: Stats): StatsHistory {
  if (ts <= (history.t.at(-1) ?? 0)) return history;
  const add = <T>(points: T[], point: T) => [...points, point].slice(-HISTORY);
  return {
    t: add(history.t, ts),
    cpu: add(history.cpu, cpu.pct),
    mem: add(history.mem, Math.round((mem.used / mem.total) * 1000) / 10),
    gpu: add(history.gpu, gpu ? gpu.util : 0),
    net: add(history.net, [Math.round(net.rxRate), Math.round(net.txRate)]),
    cores: add(history.cores, cpu.cores),
  };
}
