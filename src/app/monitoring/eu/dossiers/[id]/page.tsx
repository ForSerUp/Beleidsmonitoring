import { EuDossierDetailView } from "@/components/eu/eu-dossier-detail-view";

export default async function EuDossierDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <EuDossierDetailView id={decodeURIComponent(id)} />;
}
