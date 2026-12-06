/** The message a participant sends for an image attachment: small JSON, the image itself is a link. */
export interface ChatImageMessage {
  impa: 'image';
  id: string;
  url: string;
}

/** Data topic of a private message; the packet is addressed to one participant only. */
export const PRIVATE_CHAT_TOPIC = 'impa.dm';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Only this app's signed image links: a message must not make viewers load a foreign URL. */
const OWN_IMAGE_URL =
  /^\/api\/rooms\/[^/?#]+\/chat-images\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\?exp=\d{1,12}&sig=[A-Za-z0-9_-]+$/i;

/** Reads an image attachment message; ordinary text (or a malformed/spoofed one) returns null. */
export function parseChatImageMessage(text: string): ChatImageMessage | null {
  if (!text.startsWith('{')) return null;
  try {
    const value = JSON.parse(text) as Partial<ChatImageMessage>;
    if (value.impa !== 'image' || typeof value.id !== 'string' || typeof value.url !== 'string') return null;
    if (!UUID.test(value.id) || !OWN_IMAGE_URL.test(value.url)) return null;
    return { impa: 'image', id: value.id, url: value.url };
  } catch {
    return null;
  }
}
