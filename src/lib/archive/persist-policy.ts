import { createServiceClient } from "@/lib/supabase/admin";
import { isDemoMode } from "@/lib/supabase/config";

/** Whether server-side jobs/cron should write to Supabase (service role). */
export function canPersistToSupabase(): boolean {
  if (isDemoMode()) return false;
  return Boolean(createServiceClient());
}
