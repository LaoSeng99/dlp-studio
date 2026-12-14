import type { NotifyApi, ShellApi } from '../types';

export interface FakeShell extends ShellApi {
  calls: { op: 'open' | 'reveal'; path: string }[];
}

export function createFakeShell(): FakeShell {
  const calls: FakeShell['calls'] = [];
  return {
    calls,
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
