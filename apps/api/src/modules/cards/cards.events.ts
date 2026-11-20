/** Events published by the cards module (added to the SDK EventMap). */
declare module '@rnp/plugin-sdk' {
  interface EventMap {
    'lead.created': { leadId: string; cardId: string; ownerId: string };
    'appointment.booked': {
      appointmentId: string;
      cardId: string;
      ownerId: string;
      startsAt: string;
    };
  }
}

export {};
