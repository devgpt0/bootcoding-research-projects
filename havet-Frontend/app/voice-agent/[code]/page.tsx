import VoiceAgentAssessment from "./VoiceAgentAssessment";

export default async function VoiceAgentPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  return <VoiceAgentAssessment code={code} />;
}
