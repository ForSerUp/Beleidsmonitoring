import { NextResponse } from "next/server";
import { z } from "zod";
import { sendEmail } from "@/lib/notifications/email";

export const runtime = "nodejs";

const sendSchema = z.object({
  to: z.string().min(3, "E-mailadres is verplicht"),
  subject: z.string().min(1, "Onderwerp is verplicht"),
  message: z.string().min(1, "Bericht is verplicht"),
});

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as unknown;
    const parsed = sendSchema.parse(body);

    const result = await sendEmail({
      to: parsed.to,
      subject: parsed.subject,
      text: parsed.message,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Verzenden van e-mail mislukt";
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}
