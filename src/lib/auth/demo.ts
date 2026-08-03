import { DEMO_USER } from "@/lib/data/seed";
import type { UserProfile } from "@/lib/types";

/** Demo login password for local development (not for production). */
export const DEMO_PASSWORD = "demo";

export function isDemoMode(): boolean {
  return !process.env.NEXT_PUBLIC_SUPABASE_URL;
}

export function getDemoUser(): UserProfile {
  return { ...DEMO_USER };
}

export interface DemoSession {
  user: UserProfile;
  isAuthenticated: boolean;
  mode: "demo";
}

export function createDemoSession(): DemoSession {
  return {
    user: getDemoUser(),
    isAuthenticated: true,
    mode: "demo",
  };
}

export function validateDemoCredentials(
  email: string,
  password: string,
): boolean {
  return (
    email.trim().toLowerCase() === DEMO_USER.email.toLowerCase() &&
    password === DEMO_PASSWORD
  );
}
