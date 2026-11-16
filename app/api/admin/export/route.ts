import { NextResponse } from "next/server";
import { fail } from "@/lib/api";
import { isAdmin } from "@/lib/session";
import { exportDemographics, exportSubmission, listSubmissions } from "@/lib/store";

// GET /api/admin/export?id=<submission>   one submission
// GET /api/admin/export?all=1             all finalized submissions
// GET /api/admin/export?demographics=1    participant-level pages, keyed by code
export async function GET(req: Request) {
  if (!(await isAdmin())) return fail("forbidden", 403);
  const q = new URL(req.url).searchParams;
  let data: unknown;
  let name: string;
  if (q.get("demographics")) {
    data = exportDemographics();
    name = "demographics.json";
  } else if (q.get("id")) {
    data = exportSubmission(q.get("id")!);
    if (!data) return fail("not found", 404);
    name = `submission-${q.get("id")}.json`;
  } else {
    data = listSubmissions()
      .filter((s) => s.status === "finalized")
      .map((s) => exportSubmission(s.id));
    name = "submissions.json";
  }
  return new NextResponse(JSON.stringify(data, null, 2), {
    headers: { "content-type": "application/json", "content-disposition": `attachment; filename="${name}"` },
  });
}
