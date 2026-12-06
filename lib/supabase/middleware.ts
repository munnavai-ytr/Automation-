import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { getSupabasePublicConfig } from './config';

const AUTH_ROUTES = ['/login', '/signup'];
const PROTECTED_ROUTES = [
  '/',
  '/keys-models',
  '/agent-chat',
  '/connect',
  '/workspace',
  '/settings',
];

function matchesRoute(pathname: string, routes: string[]): boolean {
  return routes.some((route) =>
    route === '/'
      ? pathname === '/'
      : pathname === route || pathname.startsWith(`${route}/`)
  );
}

export async function updateSession(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const { url, anonKey, isConfigured } = getSupabasePublicConfig();

  // If Supabase is not configured yet, protect app routes by routing to /login
  if (!isConfigured) {
    if (matchesRoute(pathname, PROTECTED_ROUTES)) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = '/login';
      return NextResponse.redirect(loginUrl);
    }
    return NextResponse.next({ request });
  }

  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  // Always validate user session via getUser() rather than getSession()
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isAuthRoute = matchesRoute(pathname, AUTH_ROUTES);
  const isProtectedRoute = matchesRoute(pathname, PROTECTED_ROUTES);

  if (!user && isProtectedRoute) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    if (pathname !== '/') {
      loginUrl.searchParams.set('next', pathname);
    }
    return NextResponse.redirect(loginUrl);
  }

  if (user && (isAuthRoute || pathname === '/')) {
    const appUrl = request.nextUrl.clone();
    appUrl.pathname = '/keys-models';
    appUrl.searchParams.delete('next');
    return NextResponse.redirect(appUrl);
  }

  return supabaseResponse;
}
