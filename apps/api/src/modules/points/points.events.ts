/** Events published by the points module (added to the SDK EventMap). */
declare module '@rnp/plugin-sdk' {
  interface EventMap {
    'points.awarded': { userId: string; rule: string; points: number };
    'points.level_changed': { userId: string; from: string; to: string; points: number };
  }
}

export {};
