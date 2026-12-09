import { buildDynamicQuestions, DEFAULT_QUESTIONS, type RawRoleQuestion } from "@/lib/questions";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const role = searchParams.get("role") || "Warehouse Associate";

  const apiBase =
    process.env.API_URL?.replace(/\/+$/, "") ||
    process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "");

  if (apiBase) {
    try {
      const response = await fetch(
        `${apiBase}/candidate-flow/role-questions?role=${encodeURIComponent(role)}`,
        {
          cache: "no-store",
          signal: AbortSignal.timeout(5000),
        }
      );

      if (response.ok) {
        const data = (await response.json()) as {
          role?: string;
          questions?: RawRoleQuestion[];
        };
        if (Array.isArray(data.questions) && data.questions.length > 0) {
          return Response.json({
            role: data.role ?? role,
            questions: buildDynamicQuestions(data.questions),
          });
        }
      }
    } catch {
      // Fall back to default questions if backend is unreachable.
    }
  }

  return Response.json({
    role,
    questions: DEFAULT_QUESTIONS,
  });
}
