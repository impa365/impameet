import { describe, expect, it } from 'vitest';
import { parseChatImageMessage } from '@/lib/chat';
import { chatImageUrl, detectChatImageMime, validChatImageSignature } from '@/server/chat-images/service';

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const ROOM = { id: 'd5c0a3ee-2f7b-41e7-9a9d-1c1f4f6f2b11', slug: 'sala' };
const SECRET = 'segredo-de-teste-com-mais-de-32-caracteres';

describe('chat image messages', () => {
  const url = `/api/rooms/sala/chat-images/${ID}?exp=1700000000&sig=abcDEF123_-`;

  it('reads an image message with one of our signed links', () => {
    expect(parseChatImageMessage(JSON.stringify({ impa: 'image', id: ID, url }))).toEqual({
      impa: 'image',
      id: ID,
      url,
    });
  });

  it('never lets a message point at another site', () => {
    const foreign = `https://evil.test/chat-images/${ID}?exp=1700000000&sig=abc`;
    expect(parseChatImageMessage(JSON.stringify({ impa: 'image', id: ID, url: foreign }))).toBeNull();
    expect(parseChatImageMessage('olá, tudo bem?')).toBeNull();
    expect(parseChatImageMessage('{"impa":"image"}')).toBeNull();
    expect(parseChatImageMessage('not json')).toBeNull();
  });
});

describe('chat image files', () => {
  it('recognises the three formats from their bytes', () => {
    expect(detectChatImageMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(detectChatImageMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(
      'image/png',
    );
    expect(detectChatImageMime(Buffer.from('RIFF0000WEBP', 'ascii'))).toBe('image/webp');
    expect(detectChatImageMime(Buffer.from('<svg></svg>'))).toBeNull();
    expect(detectChatImageMime(Buffer.from([0xff, 0xd8]))).toBeNull();
  });
});

describe('chat image links', () => {
  it('accepts the signature it issued and rejects changes or expiry', () => {
    const now = 1_700_000_000_000;
    const link = new URL(chatImageUrl(SECRET, ROOM, ID, now), 'https://meet.test');
    const exp = link.searchParams.get('exp');
    const sig = link.searchParams.get('sig');
    expect(validChatImageSignature(SECRET, ROOM, ID, exp, sig, now)).toBe(true);
    expect(validChatImageSignature('outro-segredo', ROOM, ID, exp, sig, now)).toBe(false);
    expect(validChatImageSignature(SECRET, { id: ROOM.id }, ID, exp, sig?.slice(0, -1) ?? null, now)).toBe(
      false,
    );
    expect(validChatImageSignature(SECRET, ROOM, ID, exp, sig, now + 2 * 24 * 60 * 60_000)).toBe(false);
  });
});
