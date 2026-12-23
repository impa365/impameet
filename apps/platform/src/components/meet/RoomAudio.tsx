'use client';

import { RoomAudioRenderer, useRoomContext } from '@livekit/components-react';
import { useEffect, useState } from 'react';
import { useT } from '@/i18n/client';
import { unlockPlayback, watchPlayback } from '@/lib/audio-playback';

/** Events that count as a user gesture everywhere, iOS Safari included. */
const GESTURES = ['click', 'touchend', 'keydown'] as const;

/**
 * Plays everyone else's audio. Every screen of the call needs exactly one, the studio guest's
 * included. While the browser blocks sound, any gesture retries and a button says what is wrong.
 */
export function RoomAudio() {
  const t = useT();
  const room = useRoomContext();
  const [blocked, setBlocked] = useState(false);

  useEffect(() => watchPlayback(room, setBlocked), [room]);

  useEffect(() => {
    const unlock = () => unlockPlayback(room);
    unlock();
    const timer = setTimeout(unlock, 1200);
    return () => clearTimeout(timer);
  }, [room]);

  // Stays on until sound really plays: the first gesture is not always enough, and iOS can
  // suspend the audio again in the middle of the call.
  useEffect(() => {
    if (!blocked) return;
    const unlock = () => unlockPlayback(room);
    const onVisible = () => {
      if (document.visibilityState === 'visible') unlock();
    };
    for (const gesture of GESTURES) window.addEventListener(gesture, unlock);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      for (const gesture of GESTURES) window.removeEventListener(gesture, unlock);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [room, blocked]);

  return (
    <>
      {blocked && (
        <button
          type="button"
          className="lk-button lk-start-audio-button meet-start-audio"
          onClick={() => unlockPlayback(room)}
        >
          {t('room.stage.startAudio')}
        </button>
      )}
      <RoomAudioRenderer />
    </>
  );
}
