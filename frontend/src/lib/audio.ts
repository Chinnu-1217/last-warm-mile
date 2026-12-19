import type { AudioType } from './api';

/** First container the browser can record that Amazon Transcribe accepts (Chrome/Firefox: webm/ogg, Safari: mp4). */
export function pickAudioType(isSupported: (t: string) => boolean): { mime: string; type: AudioType } | null {
  const options: Array<[string, AudioType]> = [
    ['audio/webm;codecs=opus', 'audio/webm'], ['audio/webm', 'audio/webm'],
    ['audio/ogg;codecs=opus', 'audio/ogg'], ['audio/mp4', 'audio/mp4'],
  ];
  for (const [mime, type] of options) if (isSupported(mime)) return { mime, type };
  return null;
}
