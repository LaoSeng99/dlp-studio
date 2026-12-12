export interface Progress {
  kind: 'progress';
  status: string;
  downloadedBytes: number | null;
  totalBytes: number | null;
  speed: number | null;
  eta: number | null;
  percent: number | null;
  filename: string | null;
}

export type ParsedLine =
  | Progress
  | { kind: 'postprocess'; status: string; postprocessor: string }
  | { kind: 'file'; path: string }
  | { kind: 'log'; text: string };

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === 'string' ? v : null);

function json(body: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(body);
    return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function parseLine(line: string): ParsedLine {
  const log = { kind: 'log', text: line } as const;

  if (line.startsWith('DLPFILE|')) {
    const path = line.slice('DLPFILE|'.length);
    return path ? { kind: 'file', path } : log;
  }
  if (line.startsWith('DLPPP|')) {
    const o = json(line.slice('DLPPP|'.length));
    const status = str(o?.status);
    const postprocessor = str(o?.postprocessor);
    return status && postprocessor ? { kind: 'postprocess', status, postprocessor } : log;
  }
  if (line.startsWith('DLP|')) {
    const o = json(line.slice('DLP|'.length));
    const status = str(o?.status);
    if (!o || !status) return log;
    return {
      kind: 'progress',
      status,
      downloadedBytes: num(o.downloaded_bytes),
      totalBytes: num(o.total_bytes),
      speed: num(o.speed),
      eta: num(o.eta),
      percent: num(o._percent),
      filename: str(o.filename),
    };
  }
  return log;
}
