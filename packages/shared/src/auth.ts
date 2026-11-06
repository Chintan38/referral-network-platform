/** Sign-in rules that the API enforces and the web app mirrors in its forms. */

export const OTP_CODE_LENGTH = 6;

/** A sign-in code: exactly OTP_CODE_LENGTH digits. */
export const OTP_CODE_PATTERN = /^\d{6}$/;

/** RFC 5321 limit for an email address. */
export const EMAIL_MAX_LENGTH = 254;
