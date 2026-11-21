/** Events published by the auth module (added to the SDK EventMap). */
declare module '@rnp/plugin-sdk' {
  interface EventMap {
    /** The member used the platform today (first sign-in or session refresh of the day). */
    'user.active': { userId: string; day: string };
  }
}

export {};
