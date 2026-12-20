/** The deploy that's live now; open pages compare it with their own (components/update-watcher). */
export function GET() {
  return Response.json({ build: process.env.NEXT_PUBLIC_BUILD_ID }, { headers: { "Cache-Control": "no-store" } });
}
