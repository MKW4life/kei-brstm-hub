export type LabAudio = {
  id: string;
  variant: "normal" | "lap3";
  originalBytes: number;
  previewBytes: number | null;
  oggBytes: number;
  auditionBytes?: number;
  sampleRate: number;
  channels: number;
  samples: number;
  loopStart: number | null;
};

export type LabTrack = {
  id: number;
  title: string;
  titleEn?: string;
  tags?: string[];
  category?: string;
  createdAt?: string;
  versions: LabAudio[];
};

export type LabManifest = {
  revision: string;
  tracks: LabTrack[];
};
