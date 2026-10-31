import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Env } from '../../config/env.js';
import { ENV } from '../tokens.js';

export interface AccessTokenPayload {
  sub: string;
  sid: string;
  typ: 'access';
}

const ISSUER = 'rnp-api';
const AUDIENCE = 'rnp';

/** Signs and verifies short-lived HS256 access tokens. */
@Injectable()
export class AccessTokenService {
  private readonly jwt = new JwtService();

  constructor(@Inject(ENV) private readonly env: Env) {}

  sign(userId: string, sessionId: string, ttlSeconds: number): string {
    const payload: AccessTokenPayload = { sub: userId, sid: sessionId, typ: 'access' };
    return this.jwt.sign(payload, {
      secret: this.env.JWT_ACCESS_SECRET,
      algorithm: 'HS256',
      expiresIn: ttlSeconds,
      issuer: ISSUER,
      audience: AUDIENCE,
    });
  }

  /** Returns the payload, or throws (TokenExpiredError / JsonWebTokenError). */
  verify(token: string): AccessTokenPayload {
    const payload = this.jwt.verify<AccessTokenPayload>(token, {
      secret: this.env.JWT_ACCESS_SECRET,
      algorithms: ['HS256'],
      issuer: ISSUER,
      audience: AUDIENCE,
    });
    if (
      payload.typ !== 'access' ||
      typeof payload.sub !== 'string' ||
      typeof payload.sid !== 'string'
    ) {
      throw new Error('Invalid token type');
    }
    return payload;
  }
}
