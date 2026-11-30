export type LabAudio = {
  id: string;
  variant: "normal" | "lap3";
  originalBytes: number;
  previewBytes: number | null;
  oggBytes: number;
  sampleRate: number;
  channels: number;
  samples: number;
  loopStart: number | null;
};

export type LabTrack = {
  id: number;
  title: string;
  versions: LabAudio[];
};

export type LabManifest = {
  revision: string;
  tracks: LabTrack[];
};
