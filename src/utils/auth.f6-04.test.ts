// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Security audit F6-04: Treasury Tracker kept the visitor's access token in
 * localStorage (`ev_token`), where any script on the page could copy it. It
 * now keeps it in memory and restores it from the accounts API's httpOnly
 * cookie (`/api/auth/session`).
 *
 * Each test plants a recognisable token in every place the old code could get
 * one (storage, the address, the session reply) and then reads every
 * value in both storage areas. The first assertion of the first test is the
 * positive control: the scan does see a planted value.
 */

vi.mock('@empoweredvote/analytics', () => ({ reset: vi.fn() }));

const SECRET = 'AT-SECRET-must-never-be-stored';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function storedValues(): string[] {
  const out: string[] = [];
  for (const store of [localStorage, sessionStorage]) {
    for (let i = 0; i < store.length; i++) out.push(store.getItem(store.key(i)!) ?? '');
    out.push(store.getItem('ev_token') ?? '');
  }
  return out;
}
const holdsSecret = () => storedValues().some((v) => v.includes(SECRET));

type Route = (url: string, init?: RequestInit) => Response | undefined;
let routes: Route[];
const ME = { id: 'acct-1', analytics_id: 'an-1', tier: 'connected', jurisdiction: { city: 'Bloomington', state: 'IN' } };

/**
 * ⚠ Node 26 defines its own `localStorage`/`sessionStorage` globals, which read
 * as undefined without `--localstorage-file` and shadow jsdom's. So each test
 * installs a plain in-memory Storage on the global both the app and this scan
 * read.
 */
class MemoryStorage implements Storage {
  private items = new Map<string, string>();
  get length() { return this.items.size; }
  key(i: number) { return [...this.items.keys()][i] ?? null; }
  getItem(k: string) { return this.items.has(k) ? this.items.get(k)! : null; }
  setItem(k: string, v: string) { this.items.set(k, String(v)); }
  removeItem(k: string) { this.items.delete(k); }
  clear() { this.items.clear(); }
}

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('localStorage', new MemoryStorage());
  vi.stubGlobal('sessionStorage', new MemoryStorage());
  window.history.replaceState(null, '', '/');
  routes = [
    (url) => (url.endsWith('/auth/session') ? json(200, { access_token: SECRET, refresh_token: 'RT' }) : undefined),
    (url, init) => {
      if (!url.endsWith('/account/me')) return undefined;
      const sent = (init?.headers as Record<string, string> | undefined)?.Authorization;
      return sent === `Bearer ${SECRET}` ? json(200, ME) : json(401, {});
    },
    (url) => (url.endsWith('/auth/logout') ? json(200, {}) : undefined),
  ];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      for (const r of routes) {
        const res = r(url, init);
        if (res) return res;
      }
      return json(404, {});
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const load = () => import('./auth');

describe('Treasury Tracker keeps the access token out of browser storage (audit F6-04)', () => {
  it('restores the session from the cookie, deletes the old stored token and stores nothing', async () => {
    localStorage.setItem('ev_token', SECRET);
    sessionStorage.setItem('ev_token', SECRET);
    expect(holdsSecret()).toBe(true); // positive control

    const auth = await load();
    const token = await auth.resolveToken();
    expect(token).toBe(SECRET);
    const user = await auth.fetchUserSession(token!);
    expect(user?.analyticsId).toBe('an-1');
    expect(user).not.toHaveProperty('accountId');
    expect(holdsSecret()).toBe(false);
    expect(localStorage.getItem('ev_token')).toBeNull();
    expect(sessionStorage.getItem('ev_token')).toBeNull();
  });

  it('refuses a token in the address (audit F6-05)', async () => {
    // A link holding someone else's token must not sign the visitor into that
    // account. The cookie check answers 401: the visitor is not signed in.
    window.history.replaceState(null, '', `/#access_token=${SECRET}`);
    routes.unshift((url) => (url.endsWith('/auth/session') ? new Response(null, { status: 401 }) : undefined));
    const auth = await load();
    expect(await auth.initAuth()).toBe('signed_out');
    expect(await auth.resolveToken()).toBeNull();
    expect(auth.getToken()).toBeNull();
    expect(window.location.hash).toBe('');
    const sentSecret = vi.mocked(fetch).mock.calls.some(
      ([, init]) => (init?.headers as Record<string, string> | undefined)?.Authorization === `Bearer ${SECRET}`,
    );
    expect(sentSecret).toBe(false);
    expect(holdsSecret()).toBe(false);
  });

  it('runs one shared session check for every caller, with credentials', async () => {
    const auth = await load();
    await Promise.all([auth.resolveToken(), auth.resolveToken(), auth.initAuth()]);
    const calls = vi.mocked(fetch).mock.calls.filter(([u]) => String(u).endsWith('/auth/session'));
    expect(calls).toHaveLength(1);
    expect(calls[0][1]?.credentials).toBe('include');
  });

  it('is signed out when the cookie gives no session', async () => {
    routes.unshift((url) => (url.endsWith('/auth/session') ? new Response(null, { status: 401 }) : undefined));
    const auth = await load();
    expect(await auth.resolveToken()).toBeNull();
  });

  it('a 401 gets a new token from the cookie and retries, storing nothing', async () => {
    const auth = await load();
    await auth.initAuth();
    auth.session.set('stale');
    const user = await auth.fetchUserSession('stale');
    expect(user?.tier).toBe('connected');
    expect(auth.getToken()).toBe(SECRET);
    expect(holdsSecret()).toBe(false);
  });

  it('a server error from the session check does NOT sign the visitor out', async () => {
    const auth = await load();
    await auth.initAuth();
    auth.session.set('still-good');
    routes.unshift((url) => (url.endsWith('/auth/session') ? json(503, {}) : undefined));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = await auth.fetchUserSession('still-good'); // /account/me answers 401
    expect(user).toBeNull();
    expect(auth.getToken()).toBe('still-good');
  });

  it('a server error from the profile itself does NOT sign the visitor out', async () => {
    routes.unshift((url) => (url.endsWith('/account/me') ? json(500, {}) : undefined));
    const auth = await load();
    const token = await auth.resolveToken();
    expect(await auth.fetchUserSession(token!)).toBeNull();
    expect(auth.getToken()).toBe(SECRET);
    expect(localStorage.getItem('ev_token')).toBeNull();
  });

  it('an unavailable first check asks again when the tab is visible, then stops', async () => {
    let sessionUp = false;
    routes.unshift((url) => (url.endsWith('/auth/session') && !sessionUp ? json(503, {}) : undefined));
    const auth = await load();
    expect(await auth.initAuth()).toBe('unavailable'); // retried once inside, ~1s
    expect(auth.getToken()).toBeNull();

    const signedIn = vi.fn();
    auth.watchForSessionReturn(signedIn);
    await Promise.resolve(); // let the watcher attach
    await new Promise((r) => setTimeout(r, 0));

    sessionUp = true;
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(signedIn).toHaveBeenCalledWith(SECRET));
    expect(auth.getToken()).toBe(SECRET);
    expect(holdsSecret()).toBe(false);

    // Stopped listening: a later event asks nothing more.
    const before = vi.mocked(fetch).mock.calls.filter(([u]) => String(u).endsWith('/auth/session')).length;
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('online'));
    await new Promise((r) => setTimeout(r, 0));
    const after = vi.mocked(fetch).mock.calls.filter(([u]) => String(u).endsWith('/auth/session')).length;
    expect(after).toBe(before);
    expect(signedIn).toHaveBeenCalledTimes(1);
  });

  it('a signed-out first check does not watch at all', async () => {
    routes.unshift((url) => (url.endsWith('/auth/session') ? new Response(null, { status: 401 }) : undefined));
    const auth = await load();
    await auth.initAuth();
    const signedIn = vi.fn();
    auth.watchForSessionReturn(signedIn);
    await new Promise((r) => setTimeout(r, 0));
    const before = vi.mocked(fetch).mock.calls.length;
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((r) => setTimeout(r, 0));
    expect(vi.mocked(fetch).mock.calls.length).toBe(before);
    expect(signedIn).not.toHaveBeenCalled();
  });

  it('sign-out ends the cookie session and forgets the token', async () => {
    const auth = await load();
    await auth.resolveToken();
    await auth.signOut();
    const logout = vi.mocked(fetch).mock.calls.find(([u]) => String(u).endsWith('/auth/logout'));
    expect(logout?.[1]?.method).toBe('POST');
    expect(logout?.[1]?.credentials).toBe('include');
    expect(auth.getToken()).toBeNull();
    expect(holdsSecret()).toBe(false);
  });
});
