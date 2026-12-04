/**
 * Auth utilities for Empowered Vote SSO integration.
 *
 * ⚠ THE ACCESS TOKEN IS KEPT IN MEMORY ONLY (security audit F6-04).
 *
 * It used to live in localStorage as `ev_token`, where any script on the page
 * could copy it. The accounts API keeps the session in an httpOnly cookie that
 * no script can read, and `/api/auth/session` trades it for a fresh token. So
 * this page asks the cookie on load and on a 401, and stores nothing.
 *
 * Start-up (once per page, shared by every caller — `initAuth`):
 * 1. Delete what older builds stored (`ev_token`, both storage areas).
 * 2. Strip any `#access_token=` from the address without using it (audit F6-05).
 * 3. Ask the cookie.
 *
 * Only a 401 from the session check signs the visitor out. A server or network
 * failure keeps whatever token is held.
 *
 * Local dev: the `/api` proxy in vite.config.ts stores that cookie for
 * localhost, and "Sign in" opens the local copy of the sign-in page
 * (`/dev-sign-in`, src/main.tsx). No setup.
 *
 * See: EV-Accounts/docs/INTEGRATION-GUIDE-v2.md §3.3
 */

import { reset } from '@empoweredvote/analytics';
import {
  accountsApiBase,
  createAccessTokenHolder,
  purgeStoredTokens,
  takeHashToken,
  signOutSession,
} from '@empoweredvote/ev-ui/session';

/** Keys older builds stored the token under. Deleted on every start-up. */
export const LEGACY_TOKEN_KEYS = ['ev_token'];

const AUTH_BASE = import.meta.env.PROD && import.meta.env.VITE_API_URL
  ? `${import.meta.env.VITE_API_URL}/api`
  : '/api';

const SESSION_API_BASE = accountsApiBase(import.meta.env.DEV);
export const session = createAccessTokenHolder({ apiBase: SESSION_API_BASE });

export type AuthStatus = 'authenticated' | 'signed_out' | 'unavailable';

export interface UserSession {
  /**
   * The id for PostHog identify(): /account/me analytics_id, an HMAC of the
   * account id made by the accounts API. It stitches one person across EV apps
   * but cannot be joined to the account outside EV (ev-cto P10-02). This app
   * does not keep the account id itself. null = do not identify.
   */
  analyticsId: string | null;
  tier: 'inform' | 'connected' | 'empowered';
  jurisdiction: {
    city: string | null;
    state: string | null;
  } | null;
}

let ready: Promise<AuthStatus> | null = null;

/**
 * Start-up, once per page: delete what older builds stored, strip any
 * `#access_token=` from the address without using it, and ask the cookie.
 * Every caller shares the one check.
 */
export function initAuth(): Promise<AuthStatus> {
  ready ??= (async () => {
    purgeStoredTokens(LEGACY_TOKEN_KEYS);
    // Audit F6-05: never accept a token from the address. A fragment carries no proof of who
    // put it there, so a link holding someone else's token would sign the visitor into that
    // account. Strip it (so it does not stay in the address bar, history or analytics) and
    // sign in from the cookie only.
    takeHashToken();
    return (await session.refresh()).status;
  })();
  return ready;
}

/**
 * When the start-up check could not reach the accounts API (`unavailable`) and
 * no token is held, nothing is signed out — the cookie is untouched, we just
 * could not ask. Ask again when the tab becomes visible or the network comes
 * back, and stop once the answer is anything but `unavailable`. On
 * `authenticated`, `onSignedIn` runs with the new token.
 *
 * Returns a function that stops listening (call it on unmount).
 */
export function watchForSessionReturn(onSignedIn: (token: string) => void): () => void {
  let stopped = false;
  let detach = () => {};
  const stop = () => {
    stopped = true;
    detach();
  };
  void initAuth().then((status) => {
    if (stopped || status !== 'unavailable' || session.get()) return;
    const retry = async () => {
      if (stopped || document.visibilityState !== 'visible') return;
      const result = await session.refresh();
      if (stopped || result.status === 'unavailable') return;
      stop();
      if (result.status === 'authenticated') onSignedIn(result.accessToken);
    };
    window.addEventListener('online', retry);
    document.addEventListener('visibilitychange', retry);
    detach = () => {
      window.removeEventListener('online', retry);
      document.removeEventListener('visibilitychange', retry);
    };
  });
  return stop;
}

/** For tests: forget the start-up check. */
export function resetAuthForTests(): void {
  ready = null;
  session.clear();
}

/** The access token held in memory, or null. */
export function getToken(): string | null {
  return session.get();
}

/**
 * The current access token once the start-up check has finished
 * (cookie session only). Never reads or writes browser storage.
 */
export async function resolveToken(): Promise<string | null> {
  await initAuth();
  return session.get();
}

const getMe = (token: string) =>
  fetch(`${AUTH_BASE}/account/me`, { headers: { Authorization: `Bearer ${token}` } });

/**
 * Fetch the current user's tier and jurisdiction from /api/account/me.
 *
 * A 401 asks the cookie for a fresh token and retries once. Only a session
 * check that answers "signed out" clears the token; a 5xx or network failure
 * keeps it (the visitor stays signed in, we just could not ask).
 * Returns null when the profile could not be read.
 */
export async function fetchUserSession(token: string): Promise<UserSession | null> {
  try {
    let res = await getMe(token);
    if (res.status === 401) {
      const refreshed = await session.refresh();
      if (refreshed.status !== 'authenticated') return null;
      res = await getMe(refreshed.accessToken);
    }
    if (!res.ok) return null;
    const data = await res.json();
    return {
      analyticsId: data.analytics_id ?? null,
      tier: data.tier,
      jurisdiction: data.jurisdiction
        ? { city: data.jurisdiction.city ?? null, state: data.jurisdiction.state ?? null }
        : null,
    };
  } catch {
    return null;
  }
}

/**
 * The sign-in page that returns the user to Treasury Tracker: the real one in
 * production, the local copy (`/dev-sign-in`) in dev.
 */
export function getLoginUrl(): string {
  const returnUrl = window.location.origin + '/';
  return import.meta.env.DEV
    ? `/dev-sign-in?redirect=${encodeURIComponent(returnUrl)}`
    : `https://accounts.empowered.vote/login?redirect=${encodeURIComponent(returnUrl)}`;
}

/**
 * Sign the user out: end the cookie session (so the next load does not sign
 * them straight back in), forget the token, and reload so auth routing sends
 * them to landing.
 */
export async function signOut(): Promise<void> {
  // Never throws: offline, the cookie stays until it expires.
  await signOutSession({ apiBase: SESSION_API_BASE, accessToken: session.get() });
  session.clear();
  // Drop the PostHog identity so a shared device doesn't blend two people.
  reset();
  window.location.href = '/';
}
