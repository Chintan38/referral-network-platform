import type { Outcome } from '@rnp/shared';

/** Events published by the network module (added to the SDK EventMap). */
declare module '@rnp/plugin-sdk' {
  interface EventMap {
    'connection.created': { connectionId: string; ownerId: string };
    'ask.created': { askId: string; askerId: string; source: 'DIRECT' | 'MAGIC_ASK' };
    'ask.matched': { askId: string; newMatches: number };
    'ask.closed': { askId: string; askerId: string; reason: 'CLOSED' | 'EXPIRED' | 'ERASED' };
    'intro.requested': { askId: string; matchId: string; holderId: string };
    'intro.accepted': {
      askId: string;
      matchId: string;
      introductionId: string;
      askerId: string;
      holderId: string;
    };
    'intro.declined': { askId: string; matchId: string; holderId: string };
    'intro.outcome_marked': {
      introductionId: string;
      askId: string;
      userId: string;
      role: 'ASKER' | 'HOLDER';
      outcome: Outcome;
      dealValue: number | null;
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
