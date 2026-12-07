import { describe, expect, it } from 'vitest';
import { parseTranslationPayload } from '@/lib/translation';

describe('live translation payload', () => {
  it('updates the offered languages without a rejoin', () => {
    expect(
      parseTranslationPayload(
        JSON.stringify({ translation: { mode: 'both', engine: 'fish', languages: ['pt', 'en'] } }),
      ),
    ).toEqual({ mode: 'both', engine: 'fish', languages: ['pt', 'en'] });
  });

  it('clears the picker when the organizer turns translation off', () => {
    expect(parseTranslationPayload(JSON.stringify({ translation: null }))).toEqual({
      mode: 'off',
      engine: 'fish',
      languages: [],
    });
  });

  it('drops languages the room does not offer and ignores malformed payloads', () => {
    expect(
      parseTranslationPayload(
        JSON.stringify({
          translation: { mode: 'captions', engine: 'azure', languages: ['en', 'de', 'pt'] },
        }),
      ),
    ).toEqual({ mode: 'captions', engine: 'azure', languages: ['en', 'pt'] });
    expect(parseTranslationPayload('not json')).toBeNull();
    expect(parseTranslationPayload(JSON.stringify({}))).toBeNull();
  });
});
