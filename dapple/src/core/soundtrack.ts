/** Recording declared in a figure’s presentation, shared by browser and CLI. */
export interface SoundtrackSpec {
  src: string;
  title: string;
  artist?: string;
  credit?: string;
  loop?: boolean;
}
