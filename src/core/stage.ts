export type Node = 'start' | 'video' | 'audio' | 'av' | 'pp' | 'done';

export interface StagePlan {
  nodes: Node[];
  ppLabel: string;
}
