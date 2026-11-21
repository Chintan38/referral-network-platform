/** Events published by the testimonials module (added to the SDK EventMap). */
declare module '@rnp/plugin-sdk' {
  interface EventMap {
    'testimonial.added': { testimonialId: string; authorId: string; subjectId: string };
    'testimonial.approved': {
      testimonialId: string;
      authorId: string;
      subjectId: string;
      rating?: number;
    };
  }
}

export {};
