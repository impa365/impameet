'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { type AudioPrefs, loadAudioPrefs, saveAudioPrefs, subscribeAudioPrefs } from './audio-prefs';

/**
 * Audio preferences of this browser. The first render reads storage (the values only steer
 * capture constraints, never markup), so the microphone already starts with the saved choices.
 */
export function useAudioPrefs(): [AudioPrefs, (patch: Partial<AudioPrefs>) => void] {
  const [prefs, setPrefs] = useState<AudioPrefs>(() => loadAudioPrefs());
  const current = useRef(prefs);
  current.current = prefs;
  useEffect(() => subscribeAudioPrefs(setPrefs), []);
  const update = useCallback((patch: Partial<AudioPrefs>) => {
    const next = { ...current.current, ...patch };
    current.current = next;
    setPrefs(next);
    saveAudioPrefs(next);
  }, []);
  return [prefs, update];
}
