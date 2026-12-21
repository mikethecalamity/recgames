/**
 * Minimal RFC 4180 CSV: quoted fields, escaped quotes, commas/newlines in quotes,
 * CRLF. Also reads tab-separated text (what you get pasting cells from Excel or
 * Google Sheets): if the header line has tabs and no commas, tabs separate fields.
 */
export function parseCsv(text: string): string[][] {
  return parseCsvLines(text).map((r) => r.cells);
}

/** Like parseCsv, with the line of the file each row starts on, so messages can point at it. */
export function parseCsvLines(text: string): { line: number; cells: string[] }[] {
  const firstLine = text.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0] ?? "";
  const sep = firstLine.includes("\t") && !firstLine.includes(",") ? "\t" : ",";
  const rows: { line: number; cells: string[] }[] = [];
  let line = 1;
  let started = 1;
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^﻿/, ""); // Excel's byte-order mark

  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        if (c === "\n") line++;
        field += c;
      }
    } else if (c === '"' && field === "") {
      quoted = true;
    } else if (c === sep) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push({ line: started, cells: row });
      started = ++line;
      row = [];
      field = "";
    } else {
      field += c;
    }
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push({ line: started, cells: row });
  }
  // Drop fully blank lines
  return rows.filter((r) => r.cells.some((cell) => cell.trim() !== "")).map((r) => ({ line: r.line, cells: r.cells.map(unguardCell) }));
}

/** Undo toCsv's formula guard: one leading quote before =, +, -, @, tab or CR (or before another such quote). */
export const unguardCell = (s: string) => (/^''*[=+\-@\t\r]/.test(s) && s.startsWith("'") ? s.slice(1) : s);

export function toCsv(rows: (string | number | null | undefined)[][]): string {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          let s = cell == null ? "" : String(cell);
          // Spreadsheet formula injection: a leading quote makes Excel/Sheets read it as text (numbers and phones are left alone)
          // A value that already starts with that quote gets one more, so the import's unguardCell gives it back unchanged
          if ((/^[=+\-@\t\r]/.test(s) && !/^(\+[\d\s().-]+|-\d+(\.\d+)?)$/.test(s)) || /^'+[=+\-@\t\r]/.test(s)) s = `'${s}`;
          return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        })
        .join(","),
    )
    .join("\r\n");
}
