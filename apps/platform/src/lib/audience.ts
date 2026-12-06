/**
 * Who is in the room and what they may do.
 *
 * The tier is the social level (audience, member, speaker, moderator). The room policies decide
 * which tier may publish audio/video and which tier may write in the chat. The LiveKit token is
 * still the source of truth: the server computes its grants from this matrix, so a client cannot
 * widen its own permissions.
 */

export const PARTICIPANT_TIERS = ['audience', 'member', 'speaker', 'moderator'] as const;
export type ParticipantTier = (typeof PARTICIPANT_TIERS)[number];

export const CHAT_POLICIES = ['everyone', 'members', 'speakers', 'moderators', 'off'] as const;
export type ChatPolicy = (typeof CHAT_POLICIES)[number];

export const PUBLISH_POLICIES = ['everyone', 'speakers', 'moderators', 'off'] as const;
export type PublishPolicy = (typeof PUBLISH_POLICIES)[number];

export const QA_POLICIES = ['off', 'everyone', 'members'] as const;
export type QaPolicy = (typeof QA_POLICIES)[number];

/** The tier a signed-in member or a guest joins with, before any promotion. */
export function baseTier(role: 'moderator' | 'participant' | 'guest'): ParticipantTier {
  if (role === 'moderator') return 'moderator';
  if (role === 'guest') return 'audience';
  return 'member';
}

/** The tier stored in the participant's attributes; older participants fall back to the role. */
export function tierOf(role: string | undefined, tier: string | undefined): ParticipantTier {
  if (tier && (PARTICIPANT_TIERS as readonly string[]).includes(tier)) {
    return tier as ParticipantTier;
  }
  if (role === 'moderator') return 'moderator';
  if (role === 'guest') return 'audience';
  return 'member';
}

/** May this tier turn on the microphone, camera or screen share? */
export function canPublish(tier: ParticipantTier, policy: PublishPolicy): boolean {
  switch (policy) {
    case 'off':
      return false;
    case 'everyone':
      return true;
    case 'speakers':
      return tier === 'speaker' || tier === 'moderator';
    case 'moderators':
      return tier === 'moderator';
  }
}

/** May this tier write in the main chat (and send reactions)? */
export function canChat(tier: ParticipantTier, policy: ChatPolicy): boolean {
  switch (policy) {
    case 'off':
      return false;
    case 'everyone':
      return true;
    case 'members':
      return tier === 'member' || tier === 'speaker' || tier === 'moderator';
    case 'speakers':
      return tier === 'speaker' || tier === 'moderator';
    case 'moderators':
      return tier === 'moderator';
  }
}

/** May this tier send a question to the production? */
export function canAsk(tier: ParticipantTier, policy: QaPolicy): boolean {
  if (policy === 'off') return false;
  if (policy === 'everyone') return true;
  return tier !== 'audience';
}

/** A short label key for the UI, kept here so server and client agree on the names. */
export function tierKey(tier: ParticipantTier): string {
  return `room.tier.${tier}`;
}
