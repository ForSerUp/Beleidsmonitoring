import { NextResponse } from "next/server";
import { tweedeKamerAdapter } from "@/lib/sources/tweede-kamer";
import { createServiceClient } from "@/lib/supabase/admin";
import { mapDocumentRow } from "@/lib/supabase/mappers";

export const runtime = "nodejs";

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

/**
 * Resolves a document by Supabase UUID or Tweede Kamer external id.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  const externalId = searchParams.get("externalId");

  if (id && isUuid(id)) {
    const supabase = createServiceClient();
    if (!supabase) {
      return NextResponse.json(
        { ok: false, error: "Service client niet beschikbaar" },
        { status: 503 },
      );
    }
    const { data, error } = await supabase
      .from("bm_documents")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (error || !data) {
      return NextResponse.json(
        { ok: false, error: error?.message ?? "Document niet gevonden" },
        { status: 404 },
      );
    }
    return NextResponse.json({ ok: true, document: mapDocumentRow(data) });
  }

  if (!externalId) {
    return NextResponse.json(
      { ok: false, error: "id of externalId is verplicht" },
      { status: 400 },
    );
  }

  try {
    const document = await tweedeKamerAdapter.fetchDocumentById(externalId);
    return NextResponse.json({ ok: true, document });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error ? error.message : "Document ophalen mislukt",
      },
      { status: 502 },
    );
  }
}
