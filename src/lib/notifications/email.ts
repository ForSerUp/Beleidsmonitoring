/**
 * Server-only e-mail sender. Never import this from a "use client" file —
 * it reads secret environment variables and (for SMTP) pulls in Node-only
 * modules that cannot be bundled for the browser.
 */

export interface SendEmailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export type EmailProvider = "resend" | "smtp" | "none";

export interface SendEmailResult {
  sent: boolean;
  simulated: boolean;
  provider: EmailProvider;
  error?: string;
}

const DEFAULT_FROM = "Beleidsmonitor <notificaties@beleidsmonitor.nl>";

function toHtml(text: string): string {
  return `<p style="font-family:sans-serif;white-space:pre-wrap;">${text.replace(
    /\n/g,
    "<br/>",
  )}</p>`;
}

async function sendViaResend(
  input: SendEmailInput,
  apiKey: string,
): Promise<SendEmailResult> {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM || DEFAULT_FROM,
      to: [input.to],
      subject: input.subject,
      text: input.text,
      html: input.html ?? toHtml(input.text),
    }),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => response.statusText);
    throw new Error(`Resend-fout (${response.status}): ${errorText}`);
  }

  return { sent: true, simulated: false, provider: "resend" };
}

async function sendViaSmtp(input: SendEmailInput): Promise<SendEmailResult> {
  const host = process.env.SMTP_HOST!;
  const user = process.env.SMTP_USER!;
  const pass = process.env.SMTP_PASS!;
  const port = Number(process.env.SMTP_PORT ?? 587);
  const secure = process.env.SMTP_SECURE === "true";

  // Dynamic import keeps this Node-only dependency out of any bundle that
  // doesn't actually need SMTP (e.g. when Resend is configured instead).
  const nodemailer = await import("nodemailer");
  const transport = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
  });

  await transport.sendMail({
    from: process.env.EMAIL_FROM || DEFAULT_FROM,
    to: input.to,
    subject: input.subject,
    text: input.text,
    html: input.html ?? toHtml(input.text),
  });

  return { sent: true, simulated: false, provider: "smtp" };
}

function logSimulated(input: SendEmailInput): SendEmailResult {
  console.info(
    `[e-mail gesimuleerd] Aan: ${input.to} — Onderwerp: ${input.subject}\n${input.text}`,
  );
  return { sent: false, simulated: true, provider: "none" };
}

/**
 * Sends an e-mail using RESEND_API_KEY when set, otherwise SMTP_* env vars
 * when set, otherwise logs the message and reports it as simulated so the
 * UI can show "e-mail gesimuleerd".
 */
export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const resendKey = process.env.RESEND_API_KEY;
  if (resendKey) {
    try {
      return await sendViaResend(input, resendKey);
    } catch (error) {
      console.error("[email] Resend-verzending mislukt, val terug op simulatie:", error);
      return {
        ...logSimulated(input),
        error: error instanceof Error ? error.message : "Onbekende Resend-fout",
      };
    }
  }

  const smtpConfigured =
    process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS;
  if (smtpConfigured) {
    try {
      return await sendViaSmtp(input);
    } catch (error) {
      console.error("[email] SMTP-verzending mislukt, val terug op simulatie:", error);
      return {
        ...logSimulated(input),
        error: error instanceof Error ? error.message : "Onbekende SMTP-fout",
      };
    }
  }

  return logSimulated(input);
}
