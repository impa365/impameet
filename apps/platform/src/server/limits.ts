import { RateLimiter } from './security/rate-limit';

const MINUTE = 60_000;

export const limits = {
  signupPerIp: new RateLimiter(5, 10 * MINUTE),
  loginPerIp: new RateLimiter(20, MINUTE),
  loginPerAccount: new RateLimiter(5, MINUTE),
  joinPerIp: new RateLimiter(30, MINUTE),
  lobbyPollPerIp: new RateLimiter(120, MINUTE),
  handPerIp: new RateLimiter(60, MINUTE),
  /** Questions from the audience, per address (guests have no account). */
  questionPerIp: new RateLimiter(10, 10 * MINUTE),
  moderationPerUser: new RateLimiter(120, MINUTE),
  writePerUser: new RateLimiter(60, MINUTE),
  /** A producer clicks a lot during a live show (on/off stage, banners, layouts). */
  studioPerProducer: new RateLimiter(240, MINUTE),
};
