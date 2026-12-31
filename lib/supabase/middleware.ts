import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import {
  LRC_ORIGIN,
  WWA_SUPABASE_ANON_KEY,
  WWA_SUPABASE_URL,
  hasLrcAccess,
  hubLoginUrl,
  normalizeEmail,
  safeNextPath,
} from '@/lib/wwa-auth';
import { hasDuplicateSession, sessionCookieNames } from '@/lib/auth-cookies';

function expireHostCookies(response: NextResponse, names: string[]) {
  for (const name of new Set(names)) {
    response.cookies.set(name, '', { path: '/', maxAge: 0 });
  }
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

const PROTECTED_PAGES = ['/dashboard', '/tool', '/editor'];
const PUBLIC_API_PREFIXES = ['/api/stripe-webhook', '/api/waitlist'];
type CookieUpdate = { name: string; value: string; options?: any };

function copyCookies(target: NextResponse, source: NextResponse) {
  source.cookies.getAll().forEach((cookie) => target.cookies.set(cookie));
  return target;
}

export async function updateSession(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const header = request.headers.get('cookie');
  const sharedHost = request.nextUrl.hostname.endsWith('.workinwithai.com');
  const hubNames = sharedHost ? sessionCookieNames(header, WWA_SUPABASE_URL) : [];
  if (pathname === '/login' || pathname === '/signup') {
    const next = safeNextPath(request.nextUrl.searchParams.get('redirect'));
    const returnTo = `${LRC_ORIGIN}/auth/wwa-bridge?next=${encodeURIComponent(next)}`;
    return expireHostCookies(NextResponse.redirect(hubLoginUrl(returnTo)), hubNames);
  }

  if (pathname === '/pricing' || pathname.startsWith('/pricing/')) {
    return NextResponse.redirect(new URL('/membership', request.url), 308);
  }

  const isApi = pathname.startsWith('/api/');
  const isPublicApi = isApi && PUBLIC_API_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  const isProtectedApi = isApi && !isPublicApi;
  const isProtectedPage = PROTECTED_PAGES.some((prefix) => pathname.startsWith(prefix));

  // Inspect the raw header before Next collapses duplicate names. Removing
  // only LRC-host cookies leaves the hub's shared session for the retry.
  if ((isProtectedPage || pathname === '/auth/wwa-bridge') && request.method === 'GET' &&
      hasDuplicateSession(hubNames) && !request.nextUrl.searchParams.has('_lrcRetry')) {
    const retry = request.nextUrl.clone();
    retry.searchParams.set('_lrcRetry', '1');
    return expireHostCookies(NextResponse.redirect(retry), hubNames);
  }
  if (!isProtectedApi && !isProtectedPage) {
    return NextResponse.next({ request });
  }

  let response = NextResponse.next({ request });
  function forwardUpdates(updates: CookieUpdate[]) {
    for (const { name, value } of updates) {
      if (value) request.cookies.set(name, value);
      else request.cookies.delete(name);
    }
    // Rebuild the downstream request after refresh, retaining earlier Set-Cookie headers.
    response = copyCookies(NextResponse.next({ request }), response);
  }
  const useSharedDomain =
    request.nextUrl.hostname === 'workinwithai.com' ||
    request.nextUrl.hostname.endsWith('.workinwithai.com');

  const wwa = createServerClient(WWA_SUPABASE_URL, WWA_SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: CookieUpdate[]) {
        forwardUpdates(cookiesToSet);
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(
            name,
            value,
            useSharedDomain
              ? { ...options, domain: '.workinwithai.com', sameSite: 'lax', secure: true }
              : options
          );
        });
      },
    },
  });

  // Stale mobile cookies can make Supabase throw during refresh rather than
  // return { error }. Treat that as signed out and let the hub renew the session.
  let wwaUser: Awaited<ReturnType<typeof wwa.auth.getUser>>['data']['user'] = null;
  try {
    const session = await wwa.auth.getUser();
    wwaUser = session.data.user;
  } catch (error) {
    console.warn('[WWA auth] Session refresh failed; restarting sign-in:', error instanceof Error ? error.message : 'expired session');
  }
  if (!wwaUser) {
    if (isProtectedApi) {
      return copyCookies(
        NextResponse.json(
          {
            error: 'WorkinWithAI login required',
            reason: 'login',
            loginUrl: hubLoginUrl(`${LRC_ORIGIN}/auth/wwa-bridge?next=%2Fdashboard`),
          },
          { status: 401 }
        ),
        response
      );
    }
    const next = safeNextPath(pathname + request.nextUrl.search);
    const returnTo = LRC_ORIGIN + '/auth/wwa-bridge?next=' + encodeURIComponent(next);
    // The hub owns its parent-domain cookies. A stale host-only copy must
    // never erase the shared login before the browser returns from the hub.
    return expireHostCookies(NextResponse.redirect(hubLoginUrl(returnTo)), hubNames);
  }

  if (!(await hasLrcAccess(wwa, wwaUser))) {
    if (isProtectedApi) {
      return copyCookies(
        NextResponse.json(
          {
            error: 'LRC Forge subscription required',
            reason: 'subscribe',
            membershipUrl: `${LRC_ORIGIN}/membership`,
          },
          { status: 402 }
        ),
        response
      );
    }
    const membership = new URL('/membership', request.url);
    membership.searchParams.set('next', `${pathname}${request.nextUrl.search}`);
    return copyCookies(NextResponse.redirect(membership), response);
  }

  const lrc = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: CookieUpdate[]) {
          forwardUpdates(cookiesToSet);
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  let expiredLocal = false;
  let lrcUser: Awaited<ReturnType<typeof lrc.auth.getUser>>['data']['user'] = null;
  try {
    const session = await lrc.auth.getUser();
    lrcUser = session.data.user;
    expiredLocal = session.error?.name === 'AuthSessionMissingError' ||
      ['refresh_token_not_found', 'refresh_token_already_used', 'session_not_found'].includes(session.error?.code || '');
  } catch (error) {
    console.warn('[LRC auth] Local session expired; restarting secure bridge:', error instanceof Error ? error.message : 'expired session');
  }
  const identitiesMatch = Boolean(
    lrcUser && normalizeEmail(lrcUser.email) === normalizeEmail(wwaUser.email)
  );

  if (!identitiesMatch) {
    if (expiredLocal) {
      expireHostCookies(response, sessionCookieNames(header, process.env.NEXT_PUBLIC_SUPABASE_URL!));
    }
    const bridgePath = `/auth/wwa-bridge?next=${encodeURIComponent(`${pathname}${request.nextUrl.search}`)}`;
    if (isProtectedApi) {
      return copyCookies(
        NextResponse.json(
          {
            error: 'LRC data session required',
            reason: 'bridge',
            bridgeUrl: `${LRC_ORIGIN}${bridgePath}`,
          },
          { status: 401 }
        ),
        response
      );
    }
    return copyCookies(NextResponse.redirect(new URL(bridgePath, request.url)), response);
  }

  return response;
}
