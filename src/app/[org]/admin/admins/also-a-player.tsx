import { everyRow } from "@/lib/paged";
import type { requireOrgStaff } from "@/lib/auth";
import { MyPlayer } from "./my-player";

/** Loads the organization's players and links once; the returned function draws one admin row's line. */
export async function alsoAPlayer(supabase: Awaited<ReturnType<typeof requireOrgStaff>>["supabase"], orgId: string, userId: string) {
  const [players, { data: links }] = await Promise.all([
    everyRow<{ id: string; first_name: string; last_name: string }>((from, to) =>
      supabase
        .from("players")
        .select("id, first_name, last_name")
        .eq("org_id", orgId)
        .order("first_name")
        .order("last_name")
        .order("id")
        .range(from, to),
    ),
    supabase.from("admin_players").select("user_id, player_id").eq("org_id", orgId).returns<{ user_id: string; player_id: string }[]>(),
  ]);
  const linked = new Map((links ?? []).map((l) => [l.user_id, l.player_id]));
  const list = players.map((p) => ({ id: p.id, name: `${p.first_name} ${p.last_name}`.trim() }));
  const names = new Map(list.map((p) => [p.id, p.name]));

  return function line(adminId: string) {
    const playerId = linked.get(adminId) ?? "";
    if (adminId !== userId)
      return playerId ? <span className="block text-sm text-neutral-500">Also a player: {names.get(playerId)}</span> : null;
    const taken = new Set([...linked].filter(([id]) => id !== userId).map(([, p]) => p));
    return <MyPlayer orgId={orgId} playerId={playerId} players={list.map((p) => ({ ...p, disabled: taken.has(p.id) }))} />;
  };
}
