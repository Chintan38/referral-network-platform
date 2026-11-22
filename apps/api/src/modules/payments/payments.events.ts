/** Events published by the payments module (added to the SDK EventMap). */
declare module '@rnp/plugin-sdk' {
  interface EventMap {
    'order.paid': {
      orderId: string;
      userId: string;
      itemType: string;
      itemKey: string;
      provider: string;
      totalPaise: number;
      taxablePaise: number;
    };
    'order.refunded': { orderId: string; userId: string; itemType: string; totalPaise: number };
    /** A member's plan changed (purchase, trial, grant, cancel, expiry). */
    'subscription.changed': {
      userId: string;
      planKey: string;
      tier: string;
      status: string;
      source: string;
    };
  }
}

export {};
