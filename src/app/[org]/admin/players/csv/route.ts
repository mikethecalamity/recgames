import { everyRow } from "@/lib/paged";
import { NextResponse, type NextRequest } from "next/server";
import { requireOrgStaff } from "@/lib/auth";
import { loadOrg } from "@/lib/org-load";
import { exampleCsv, playersCsv, type ExportPlayer } from "@/lib/player-import";
import { fieldValuesOf, type CustomField, type FieldValues } from "@/lib/types";

/** ?file=example → sample CSV for this organization's fields. ?file=export → all players. Staff only: the export has contacts. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ org: string }> }) {
  const { org: slug } = await params;
  const { org: found } = await loadOrg(slug);
  const { org, supabase } = await requireOrgStaff(found.id);
  const { data: fields } = await supabase
    .from("custom_fields")
    .select("*")
    .eq("org_id", org.id)
    .order("sort_order")
    .returns<CustomField[]>();

  let csv: string;
  let name: string;
  if (request.nextUrl.searchParams.get("file") === "export") {
    const data = await everyRow<
      Omit<ExportPlayer, "email" | "phone" | "field_values"> & {
        player_contacts: { email: string | null; phone: string | null } | null;
        player_field_values: { values: FieldValues } | null;
      }
    >((from, to) =>
      supabase
        .from("players")
        .select("slug, first_name, last_name, player_field_values(values), player_contacts(email, phone)")
        .eq("org_id", org.id)
        .order("first_name")
        .order("last_name")
        .order("id")
        .range(from, to),
    );
    const players: ExportPlayer[] = data.map((p) => ({
      ...p,
      field_values: fieldValuesOf(p),
      email: p.player_contacts?.email,
      phone: p.player_contacts?.phone,
    }));
    csv = playersCsv(players, fields ?? []);
    name = `${org.slug}-players.csv`;
  } else {
    csv = exampleCsv(fields ?? []);
    name = `${org.slug}-players-example.csv`;
  }

  // BOM so Excel opens it as UTF-8 (names with accents)
  return new NextResponse(`﻿${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
