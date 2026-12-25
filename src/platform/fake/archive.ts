import type { ArchiveApi } from '../types';

export interface FakeArchive extends ArchiveApi {
  /** Lines by list id. The fake runner reads and writes the same map. */
  lines: Map<string, string[]>;
}

export function createFakeArchive(): FakeArchive {
  const lines = new Map<string, string[]>();
  return {
    lines,
    read: async (listId) => [...(lines.get(listId) ?? [])],
    async add(listId, more) {
      lines.set(listId, [...new Set([...(lines.get(listId) ?? []), ...more])]);
    },
    async removeLines(listId, gone) {
      lines.set(listId, (lines.get(listId) ?? []).filter((l) => !gone.includes(l)));
    },
    async remove(listId) {
      lines.delete(listId);
    },
  };
}

/** `…\archives\<id>.txt` → `<id>`. */
export const listIdOf = (path: string): string => /([^\\/]+)\.txt$/.exec(path)?.[1] ?? path;
