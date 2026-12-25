import type { NotifyApi, ShellApi } from '../types';
import type { FakeFiles } from './files';

export interface FakeShell extends ShellApi {
  calls: { op: 'open' | 'reveal' | 'trash'; path: string }[];
  /** Files another program holds: trashing one rejects. */
  inUse: Set<string>;
}

export function createFakeShell(files: FakeFiles): FakeShell {
  const calls: FakeShell['calls'] = [];
  const inUse = new Set<string>();
  return {
    calls,
    inUse,
    async trash(path) {
      if (inUse.has(path)) throw '文件没有删除，可能正被别的程序使用';
      calls.push({ op: 'trash', path });
      return files.facts.delete(path);
    },
    async openPath(path) {
      calls.push({ op: 'open', path });
    },
    async revealInFolder(path) {
      calls.push({ op: 'reveal', path });
    },
  };
}

export interface FakeNotify extends NotifyApi {
  sent: { title: string; body: string }[];
}

export function createFakeNotify(): FakeNotify {
  const sent: FakeNotify['sent'] = [];
  return {
    sent,
    async notify(title, body) {
      sent.push({ title, body });
    },
  };
}
