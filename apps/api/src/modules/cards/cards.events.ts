/** Events published by the cards module (added to the SDK EventMap). */
declare module '@rnp/plugin-sdk' {
  interface EventMap {
    'lead.created': { leadId: string; cardId: string; ownerId: string };
    /** A counted view or tap on a card. Never identifies the visitor. */
    'card.interaction': {
      cardId: string;
      ownerId: string;
      type: string;
      source: string;
      device: string;
      /** Salted daily hash for unique counts; empty when the visitor asked not to be tracked. */
      visitorHash: string;
      city: string | null;
    };
    'appointment.booked': {
      appointmentId: string;
      cardId: string;
      ownerId: string;
      startsAt: string;
    };
  }
}

export {};
