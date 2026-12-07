import type { MessageKey } from '@/i18n/keys';
import type { ChatPolicy, PublishPolicy, QaPolicy } from './audience';

/** Labels shared by the room settings (organizer) and the in-call controls (moderators). */
export const CHAT_LABEL: Record<ChatPolicy, MessageKey> = {
  everyone: 'dashboard.roomSettings.chat.everyone',
  members: 'dashboard.roomSettings.chat.members',
  speakers: 'dashboard.roomSettings.chat.speakers',
  moderators: 'dashboard.roomSettings.chat.moderators',
  off: 'dashboard.roomSettings.chat.off',
};

export const PUBLISH_LABEL: Record<PublishPolicy, MessageKey> = {
  everyone: 'dashboard.roomSettings.publish.everyone',
  speakers: 'dashboard.roomSettings.publish.speakers',
  moderators: 'dashboard.roomSettings.publish.moderators',
  off: 'dashboard.roomSettings.publish.off',
};

export const QA_LABEL: Record<QaPolicy, MessageKey> = {
  off: 'dashboard.roomSettings.qa.off',
  everyone: 'dashboard.roomSettings.qa.everyone',
  members: 'dashboard.roomSettings.qa.members',
};

/** The short note under the chat/publish controls, matching the current policies. */
export function audienceHintKeys(chat: ChatPolicy, publish: PublishPolicy): [MessageKey, MessageKey] {
  const chatKey: MessageKey =
    chat === 'everyone'
      ? 'dashboard.roomSettings.audienceChatEveryone'
      : chat === 'off'
        ? 'dashboard.roomSettings.audienceChatOff'
        : 'dashboard.roomSettings.audienceChatRead';
  const publishKey: MessageKey =
    publish === 'everyone'
      ? 'dashboard.roomSettings.audiencePublishEveryone'
      : publish === 'speakers'
        ? 'dashboard.roomSettings.audiencePublishSpeakers'
        : publish === 'moderators'
          ? 'dashboard.roomSettings.audiencePublishModerators'
          : 'dashboard.roomSettings.audiencePublishOff';
  return [chatKey, publishKey];
}
