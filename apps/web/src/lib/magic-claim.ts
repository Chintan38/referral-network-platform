/**
 * A Magic Ask search made before signing in. The claim token is kept in localStorage until
 * the member signs in and the search is turned into an ask. Storage can be unavailable
 * (private windows, blocked site data); every access is guarded and failure means "no claim".
 */

const KEY = 'rnp.magicAskClaim';

export interface PendingClaim {
  token: string;
  query: string;
  expiresAt: string;
}

export function savePendingClaim(claim: PendingClaim): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(claim));
  } catch {
    // Storage unavailable: the guest can still search again after signing in.
  }
}

export function readPendingClaim(): PendingClaim | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const claim = JSON.parse(raw) as PendingClaim;
    if (!claim.token || new Date(claim.expiresAt).getTime() <= Date.now()) {
      localStorage.removeItem(KEY);
      return null;
    }
    return claim;
  } catch {
    return null;
  }
}

export function clearPendingClaim(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing stored.
  }
}
