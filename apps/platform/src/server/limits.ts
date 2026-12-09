import { RateLimiter } from './security/rate-limit';

const MINUTE = 60_000;

export const limits = {
  signupPerIp: new RateLimiter(5, 10 * MINUTE),
  loginPerIp: new RateLimiter(20, MINUTE),
  loginPerAccount: new RateLimiter(5, MINUTE),
  joinPerIp: new RateLimiter(30, MINUTE),
  lobbyPollPerIp: new RateLimiter(120, MINUTE),
  handPerIp: new RateLimiter(60, MINUTE),
  captionLanguagePerIp: new RateLimiter(120, MINUTE),
  /** Questions from the audience: a generous ceiling per address and a fair limit per person. */
  questionPerIp: new RateLimiter(100, 10 * MINUTE),
  questionPerIdentity: new RateLimiter(5, 10 * MINUTE),
  moderationPerUser: new RateLimiter(120, MINUTE),
  /** Image attachments: small files, but enough of them to fill the database. */
  chatImagePerIdentity: new RateLimiter(12, MINUTE),
  /** Text messages a client asks the server to keep in the meeting history. */
  chatMessagePerIdentity: new RateLimiter(120, MINUTE),
  writePerUser: new RateLimiter(60, MINUTE),
  /** A producer clicks a lot during a live show (on/off stage, banners, layouts). */
  studioPerProducer: new RateLimiter(240, MINUTE),
  /** Playout uploads are large: keep the room library and the disk bounded. */
  studioMediaUploadPerUser: new RateLimiter(20, 60 * MINUTE),
};
