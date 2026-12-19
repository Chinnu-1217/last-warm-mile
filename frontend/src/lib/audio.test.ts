import { describe, expect, it } from 'vitest';
import { pickAudioType } from './audio';

describe('pickAudioType', () => {
  it('prefers webm/opus (Chrome, Firefox), falls back to mp4 (Safari), null if nothing usable', () => {
    expect(pickAudioType(() => true)).toEqual({ mime: 'audio/webm;codecs=opus', type: 'audio/webm' });
    expect(pickAudioType((t) => t === 'audio/mp4')).toEqual({ mime: 'audio/mp4', type: 'audio/mp4' });
    expect(pickAudioType((t) => t.startsWith('audio/ogg'))).toEqual({ mime: 'audio/ogg;codecs=opus', type: 'audio/ogg' });
    expect(pickAudioType(() => false)).toBeNull();
  });
});
