import { DocumentDetailView } from "@/components/documents/document-detail-view";

export default async function DocumentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const resolvedSearchParams = await searchParams;
  const q = resolvedSearchParams.q;
  const query = Array.isArray(q) ? q[0] : q;
  const fromParam = resolvedSearchParams.from;
  const from = Array.isArray(fromParam) ? fromParam[0] : fromParam;

  return <DocumentDetailView id={decodeURIComponent(id)} query={query} from={from} />;
}
