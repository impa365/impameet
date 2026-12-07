/** Live translation: one engine per room, target languages chosen by the organizer. */

import { VOICE_LANGUAGES } from './providers';

export const TRANSLATION_MODES = ['off', 'captions', 'dubbing', 'both'] as const;
export type TranslationMode = (typeof TRANSLATION_MODES)[number];

export const TRANSLATION_ENGINES = ['fish', 'google', 'azure'] as const;
export type TranslationEngine = (typeof TRANSLATION_ENGINES)[number];

export const TRANSLATION_LANGUAGES = VOICE_LANGUAGES;
export type TranslationLanguage = (typeof TRANSLATION_LANGUAGES)[number];

/** Which provider credentials the platform super admin has configured. */
export interface EngineAvailability {
  google: boolean;
  azure: boolean;
}

/** Sensible starting voices; the super admin can replace them with any provider voice. */
export const DEFAULT_ENGINE_VOICES: Record<
  Exclude<TranslationEngine, 'fish'>,
  Record<TranslationLanguage, string>
> = {
  google: {
    pt: 'pt-BR-Wavenet-A',
    en: 'en-US-Wavenet-D',
    es: 'es-ES-Wavenet-B',
  },
  azure: {
    pt: 'pt-BR-FranciscaNeural',
    en: 'en-US-AriaNeural',
    es: 'es-ES-ElviraNeural',
  },
};

/** LiveKit participant attributes used by the captions/dubbing worker and the browser. */
export const CAPTION_LANGUAGE_ATTRIBUTE = 'impa.captionLang';
export const DUB_LANGUAGE_ATTRIBUTE = 'impa.dubLang';
export const TRANSLATION_VOICE_ATTRIBUTE = 'impa.voice';

/** Server-to-room data topic: the organizer changed the translation settings. */
export const TRANSLATION_TOPIC = 'impa.translation';

/** A sane technical ceiling, not a product rule: the catalogue itself is optional. */
export const MAX_TRANSLATION_VOICES = 50;
export const VOICE_ID_PATTERN = /^[A-Za-z0-9_-]{4,64}$/;

/** One entry of the organization's optional Fish voice catalogue. */
export interface TranslationVoice {
  id?: string;
  name: string;
  voiceId: string;
  languages: TranslationLanguage[];
  isDefault: boolean;
  position?: number;
}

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
  /** The optional catalogue; empty means the agent voices are the fallback. */
  voices: TranslationVoice[];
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

export interface TranslationUpdate {
  mode: TranslationMode;
  engine: TranslationEngine;
  languages: TranslationLanguage[];
}

/**
 * Parses the server's `impa.translation` payload. `translation: null` means the organizer turned
 * it off; a malformed payload returns null so the current picker is left alone.
 */
export function parseTranslationPayload(raw: string): TranslationUpdate | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null || !('translation' in data)) return null;
  const translation = (data as { translation: unknown }).translation;
  if (translation === null) return { mode: 'off', engine: 'fish', languages: [] };
  if (typeof translation !== 'object') return null;
  const rawTranslation = translation as { mode?: unknown; engine?: unknown; languages?: unknown };
  const mode =
    typeof rawTranslation.mode === 'string' &&
    (TRANSLATION_MODES as readonly string[]).includes(rawTranslation.mode)
      ? (rawTranslation.mode as TranslationMode)
      : 'off';
  const engine =
    typeof rawTranslation.engine === 'string' &&
    (TRANSLATION_ENGINES as readonly string[]).includes(rawTranslation.engine)
      ? (rawTranslation.engine as TranslationEngine)
      : 'fish';
  const languages = Array.isArray(rawTranslation.languages)
    ? rawTranslation.languages.filter(
        (language): language is TranslationLanguage =>
          typeof language === 'string' && (TRANSLATION_LANGUAGES as readonly string[]).includes(language),
      )
    : [];
  return { mode, engine, languages: mode === 'off' ? [] : languages };
}

/** Fish always works; Google/Azure work once the platform has their credentials. */
export function engineAvailable(engine: TranslationEngine, availability?: EngineAvailability): boolean {
  if (engine === 'fish') return true;
  return availability?.[engine] === true;
}
