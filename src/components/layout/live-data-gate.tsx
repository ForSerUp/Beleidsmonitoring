"use client";

import { use, useEffect } from "react";
import { useRouter } from "next/navigation";
import { isAuthSkipped, isDemoMode } from "@/lib/supabase/config";
import { ensureHydrated, isAuthenticated } from "@/lib/data/live-store";

/**
 * Suspends children until the Supabase-backed live cache has hydrated, so
 * synchronous reads in existing pages (dashboard, lists, monitors, ...)
 * already see live data on first render. No-op in demo or guest mode.
 */
export function LiveDataGate({ children }: { children: React.ReactNode }) {
  if (isDemoMode() || isAuthSkipped()) {
    return <>{children}</>;
  }

  use(ensureHydrated());
  return <AuthRedirectBoundary>{children}</AuthRedirectBoundary>;
}

function AuthRedirectBoundary({ children }: { children: React.ReactNode }) {
  const router = useRouter();

  useEffect(() => {
    if (!isAuthenticated()) {
      router.replace("/login");
    }
  }, [router]);

  if (!isAuthenticated()) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-sm text-slate-500">
        Doorsturen naar inloggen…
      </div>
    );
  }

  return <>{children}</>;
}
