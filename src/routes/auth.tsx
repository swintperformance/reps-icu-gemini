import { createFileRoute, Link } from '@tanstack/react-router';
import { ArrowRight, LogOut, UserCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AuthPortal } from '@/components/auth-portal';
import { useAuth } from '@/components/auth-context';
import { resolvePostAuthPath, roleDisplayLabel } from '@/lib/auth';
import { normalizeInviteCode, parseAuthPortalPath, type AuthPortalPath } from '@/lib/onboarding';
import { pageHead } from '@/lib/page-head';

interface AuthSearch {
  redirect?: string;
  mode?: 'signin' | 'signup' | 'forgot';
  path?: AuthPortalPath;
  coach?: string;
}

export const Route = createFileRoute('/auth')({
  validateSearch: (search: Record<string, unknown>): AuthSearch => {
    const out: AuthSearch = {};
    if (typeof search['redirect'] === 'string') out.redirect = search['redirect'];
    if (search['mode'] === 'signin' || search['mode'] === 'signup' || search['mode'] === 'forgot') {
      out.mode = search['mode'];
    }
    if (typeof search['path'] === 'string') {
      out.path = parseAuthPortalPath(search['path']);
    }
    if (typeof search['coach'] === 'string') {
      const normalized = normalizeInviteCode(search['coach']);
      if (normalized) out.coach = normalized;
    }
    return out;
  },
  head: () =>
    pageHead('Sign in or create an account', 'Access your reps.icu coach or athlete account.'),
  component: AccountPage,
});

function AccountPage() {
  const auth = useAuth();
  const search = Route.useSearch();

  if (!auth.loading && auth.isAuthenticated && auth.profile) {
    const workspacePath = resolvePostAuthPath(auth.profile.role, search.redirect, {
      userId: auth.profile.id,
      coachId: auth.profile.coachId,
    });
    return (
      <main className="min-h-dvh px-6 py-12 bg-background">
        <div className="max-w-md mx-auto">
          <Link to="/" className="brand mb-10">
            reps<span className="text-muted-foreground">.icu</span>
          </Link>
          <section className="border-y border-border py-6 my-6">
            <UserCheck className="text-primary mb-3" />
            <h1 className="text-2xl font-bold">Signed in as {auth.profile.fullName}</h1>
            <p className="text-sm text-muted-foreground mt-2">{auth.profile.email}</p>
            <p className="text-xs font-medium text-foreground mt-3 uppercase tracking-wide">
              {roleDisplayLabel(auth.profile.role)} account
            </p>
          </section>
          <Button className="w-full" asChild>
            <Link to={workspacePath}>
              Continue to workspace
              <ArrowRight />
            </Link>
          </Button>
          <Button variant="outline" className="w-full mt-3" onClick={() => void auth.signOut()}>
            <LogOut />
            Sign out
          </Button>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-dvh px-6 py-12 bg-background">
      <div className="max-w-lg mx-auto">
        <Link to="/" className="brand mb-8 inline-flex">
          <span className="brand-mark">
            <i />
            <i />
            <i />
            <i />
          </span>
          reps<span className="text-muted-foreground">.icu</span>
        </Link>
        <AuthPortal
          initialMode={search.mode ?? 'signin'}
          initialPath={search.path ?? (search.coach ? 'athlete' : 'athlete')}
          initialInviteCode={search.coach ?? null}
          redirectTo={search.redirect ?? null}
        />
      </div>
    </main>
  );
}