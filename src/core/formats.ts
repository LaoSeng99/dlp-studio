export type Container = 'mp4' | 'mkv' | 'webm';
export type AudioOut = 'keep' | 'm4a' | 'mp3' | 'flac' | 'opus';

export interface FormatChoice {
  video: string | null;
  audio: string;
  container: Container;
  audioOut: AudioOut;
  rec: number;
  label: string;
}
