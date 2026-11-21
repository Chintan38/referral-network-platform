import type { Outcome } from '@rnp/shared';

/** Events published by the network module (added to the SDK EventMap). */
declare module '@rnp/plugin-sdk' {
  interface EventMap {
    'connection.created': { connectionId: string; ownerId: string };
    'ask.created': { askId: string; askerId: string; source: 'DIRECT' | 'MAGIC_ASK' };
    'ask.matched': {
      askId: string;
      newMatches: number;
      askerId?: string;
      /** Members who received a request in this round. */
      holderIds?: string[];
    };
    'ask.closed': { askId: string; askerId: string; reason: 'CLOSED' | 'EXPIRED' | 'ERASED' };
    'intro.requested': { askId: string; matchId: string; holderId: string; askerId?: string };
    'intro.accepted': {
      askId: string;
      matchId: string;
      introductionId: string;
      askerId: string;
      holderId: string;
    };
    'intro.declined': { askId: string; matchId: string; holderId: string; askerId?: string };
    'intro.outcome_marked': {
      introductionId: string;
      askId: string;
      userId: string;
      role: 'ASKER' | 'HOLDER';
      outcome: Outcome;
      dealValue: number | null;
    };
    /** A chat message in an introduction. */
    'message.sent': {
      messageId: string;
      introductionId: string;
      senderId: string;
      recipientId: string;
      /** Seconds since the other member's last message when this one replies to it. */
      responseSeconds: number | null;
    };
    /** Both sides recorded their outcome; the introduction is closed. */
    'intro.confirmed': {
      introductionId: string;
      askId: string;
      askerId: string;
      holderId: string;
      askerOutcome: Outcome;
      holderOutcome: Outcome;
      /** The asker's deal value, or the holder's when the asker gave none. */
      dealValue: number | null;
    };
  }
}

export {};
