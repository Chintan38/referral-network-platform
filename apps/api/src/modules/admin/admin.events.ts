/** Events published by the admin module (added to the SDK EventMap). */
declare module '@rnp/plugin-sdk' {
  interface EventMap {
    'report.created': { reportId: string; targetType: string; targetId: string };
    'report.resolved': {
      reportId: string;
      targetType: string;
      targetId: string;
      /** The member responsible for the content, if known. */
      ownerId: string | null;
      outcome: 'UPHELD' | 'DISMISSED';
      /** The moderator chose to apply the spam penalty to the owner. */
      penalize: boolean;
      note: string | null;
    };
  }
}

export {};
