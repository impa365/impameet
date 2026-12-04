import { describe, expect, it } from 'vitest';
import {
  baseTier,
  canChat,
  canPublish,
  tierOf,
  type ChatPolicy,
  type ParticipantTier,
  type PublishPolicy,
} from '@/lib/audience';

describe('audience tiers', () => {
  it('maps the LiveKit role to the base tier', () => {
    expect(baseTier('moderator')).toBe('moderator');
    expect(baseTier('participant')).toBe('member');
    expect(baseTier('guest')).toBe('audience');
  });

  it('reads the tier attribute and falls back to the role', () => {
    expect(tierOf('participant', 'speaker')).toBe('speaker');
    expect(tierOf('guest', undefined)).toBe('audience');
    expect(tierOf('participant', 'invalid')).toBe('member');
  });

  it('lets everyone publish only when the room says everyone', () => {
    const tiers: ParticipantTier[] = ['audience', 'member', 'speaker', 'moderator'];
    expect(tiers.every((t) => canPublish(t, 'everyone'))).toBe(true);
    expect(tiers.filter((t) => canPublish(t, 'speakers'))).toEqual(['speaker', 'moderator']);
    expect(tiers.filter((t) => canPublish(t, 'moderators'))).toEqual(['moderator']);
    expect(tiers.some((t) => canPublish(t, 'off'))).toBe(false);
    expect(canPublish('member' as ParticipantTier, 'speakers' as PublishPolicy)).toBe(false);
  });

  it('lets the audience read but not write when chat is for members', () => {
    expect(canChat('audience', 'members')).toBe(false);
    expect(canChat('member', 'members')).toBe(true);
    expect(canChat('speaker', 'members')).toBe(true);
    expect(canChat('moderator', 'members')).toBe(true);
    expect(canChat('audience', 'everyone')).toBe(true);
    expect(canChat('audience', 'off')).toBe(false);
    expect(canChat('member' as ParticipantTier, 'members' as ChatPolicy)).toBe(true);
  });
});
