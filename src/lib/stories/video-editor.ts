export type StoryTimelineClip = {
  sceneNumber: number;
  storagePath: string;
  previewUrl?: string;
};

export function orderedStoryClips(clips: StoryTimelineClip[], sceneCount: number): StoryTimelineClip[] {
  return clips.filter(clip =>
    Number.isInteger(clip.sceneNumber) && clip.sceneNumber >= 1 &&
    clip.sceneNumber <= sceneCount && Boolean(clip.storagePath))
    .sort((a, b) => a.sceneNumber - b.sceneNumber);
}

export function moveTimelineScene(order: number[], scene: number, direction: -1 | 1): number[] {
  const index = order.indexOf(scene);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= order.length) return order;
  const next = [...order];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function selectMp4RecorderMime(isSupported: (mime: string) => boolean): string | null {
  // Never label a WebM, HEVC or other container as a Windows-compatible MP4.
  const options = [
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/mp4;codecs=avc1,mp4a.40.2",
    "video/mp4",
  ];
  return options.find(isSupported) || null;
}

export const STORY_EDITOR_MAX_INPUT_BYTES = 240 * 1024 * 1024;
