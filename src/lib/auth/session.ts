"use client";

import { createClient } from "@/lib/supabase/client";
import { invalidateLiveStore } from "@/lib/data/live-store";

export interface AuthActionResult {
  ok: boolean;
  error?: string;
  needsEmailConfirmation?: boolean;
}

function toMessage(error: unknown, fallback: string): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return fallback;
}

/**
 * Translates common Supabase Auth error messages into actionable Dutch
 * copy. Falls back to the raw Supabase message when we don't recognise it,
 * so nothing is ever silently swallowed.
 */
function mapAuthError(message: string): string {
  const normalised = message.toLowerCase();

  if (normalised.includes("invalid login credentials")) {
    return "Ongeldige inloggegevens. Controleer uw e-mailadres en wachtwoord. Nog geen account? Registreer via /register — de demo-inloggegevens (demo@beleidsmonitor.nl) werken alleen als NEXT_PUBLIC_DEMO_MODE=true staat.";
  }
  if (normalised.includes("email not confirmed")) {
    return "Bevestig eerst uw e-mailadres via de link die u bij het registreren heeft ontvangen voordat u kunt inloggen. Geen e-mail ontvangen? Controleer uw spamfolder of vraag in Supabase Dashboard → Authentication → Providers → Email na of 'Confirm email' aan staat.";
  }
  if (normalised.includes("user already registered")) {
    return "Er bestaat al een account met dit e-mailadres. Log in via /login of gebruik 'Wachtwoord vergeten'.";
  }
  if (normalised.includes("password should be at least")) {
    return "Wachtwoord voldoet niet aan de minimale lengte-eis.";
  }
  if (normalised.includes("rate limit") || normalised.includes("too many requests")) {
    return "Te veel pogingen. Wacht even en probeer het opnieuw.";
  }

  return message;
}

/** Live-mode counterpart to the demo login flow. No-op in demo mode. */
export async function signInLive(
  email: string,
  password: string,
): Promise<AuthActionResult> {
  try {
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (error) return { ok: false, error: mapAuthError(error.message) };
    invalidateLiveStore();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: mapAuthError(toMessage(error, "Inloggen mislukt")) };
  }
}

export async function signUpLive(
  email: string,
  password: string,
  fullName: string,
  organisation?: string | null,
): Promise<AuthActionResult> {
  try {
    const supabase = createClient();
    const appUrl =
      process.env.NEXT_PUBLIC_APP_URL ??
      (typeof window !== "undefined" ? window.location.origin : undefined);
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName, organisation: organisation ?? null },
        emailRedirectTo: appUrl ? `${appUrl}/login` : undefined,
      },
    });
    if (error) return { ok: false, error: mapAuthError(error.message) };
    invalidateLiveStore();
    // With email confirmations enabled, Supabase returns a user but no
    // active session until the user clicks the confirmation link. Supabase
    // also returns a "user" with an empty `identities` array (instead of an
    // error) when the email is already registered, so surface that too.
    const identities = (data.user as { identities?: unknown[] } | null)?.identities;
    if (data.user && identities && identities.length === 0) {
      return {
        ok: false,
        error: mapAuthError("User already registered"),
      };
    }
    const needsEmailConfirmation = !data.session;
    return { ok: true, needsEmailConfirmation };
  } catch (error) {
    return { ok: false, error: mapAuthError(toMessage(error, "Registreren mislukt")) };
  }
}

export async function resetPasswordLive(
  email: string,
): Promise<AuthActionResult> {
  try {
    const supabase = createClient();
    const appUrl =
      process.env.NEXT_PUBLIC_APP_URL ??
      (typeof window !== "undefined" ? window.location.origin : undefined);
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: appUrl ? `${appUrl}/login` : undefined,
    });
    if (error) return { ok: false, error: mapAuthError(error.message) };
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: mapAuthError(toMessage(error, "Versturen van resetlink mislukt")),
    };
  }
}

export async function signOutLive(): Promise<void> {
  try {
    const supabase = createClient();
    await supabase.auth.signOut();
  } catch (error) {
    console.error("[auth] signOut failed:", error);
  } finally {
    invalidateLiveStore();
  }
}
