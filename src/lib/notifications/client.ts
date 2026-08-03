/**
 * Browser-safe helper for triggering an e-mail send through the server
 * route. Never send secrets from here — the actual provider logic and API
 * keys live server-side in `src/lib/notifications/email.ts`.
 */

export interface NotifyEmailInput {
  to: string;
  subject: string;
  message: string;
}

export interface NotifyEmailResult {
  ok: boolean;
  sent?: boolean;
  simulated?: boolean;
  provider?: string;
  error?: string;
}

export async function notifyByEmail(
  input: NotifyEmailInput,
): Promise<NotifyEmailResult> {
  try {
    const response = await fetch("/api/notifications/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    return (await response.json()) as NotifyEmailResult;
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Netwerkfout",
    };
  }
}
