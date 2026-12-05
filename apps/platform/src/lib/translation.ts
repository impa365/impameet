/** Live translation: one engine per room, target languages chosen by the organizer. */

import { VOICE_LANGUAGES } from './providers';

export const TRANSLATION_MODES = ['off', 'captions', 'dubbing', 'both'] as const;
export type TranslationMode = (typeof TRANSLATION_MODES)[number];

export const TRANSLATION_ENGINES = ['fish', 'google', 'azure'] as const;
export type TranslationEngine = (typeof TRANSLATION_ENGINES)[number];

export const TRANSLATION_LANGUAGES = VOICE_LANGUAGES;
export type TranslationLanguage = (typeof TRANSLATION_LANGUAGES)[number];

/** Language names as people see them in the picker. */
export const TRANSLATION_LANGUAGE_LABEL: Record<TranslationLanguage, string> = {
  pt: 'Português',
  en: 'English',
  es: 'Español',
};

export interface RoomTranslation {
  mode: TranslationMode;
  engine: TranslationEngine;
  languages: TranslationLanguage[];
}

export function translationEnabled(mode: TranslationMode): boolean {
  return mode !== 'off';
}

/** The translation includes translated captions (text). */
export function translatedCaptions(mode: TranslationMode): boolean {
  return mode === 'captions' || mode === 'both';
}

/** The translation includes dubbed audio. */
export function translatedAudio(mode: TranslationMode): boolean {
  return mode === 'dubbing' || mode === 'both';
}

/** The only engine implemented today; the others need their provider credentials. */
export function engineAvailable(engine: TranslationEngine): boolean {
  return engine === 'fish';
}
