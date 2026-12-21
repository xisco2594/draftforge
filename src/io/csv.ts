/** Minimal RFC 4180 CSV parser (quoted fields, escaped quotes, CRLF/LF). Returns rows with 1-based source line numbers. */
export interface CsvRow {
  readonly line: number;
  readonly cells: readonly string[];
}

export function parseCsv(text: string): CsvRow[] {
  const rows: CsvRow[] = [];
  let cells: string[] = [];
  let cur = "";
  let inQuotes = false;
  let line = 1;
  let rowStartLine = 1;
  const src = text.replace(/^\uFEFF/, "");

  const endCell = () => {
    cells.push(cur);
    cur = "";
  };
  const endRow = () => {
    endCell();
    if (!(cells.length === 1 && cells[0]!.trim() === "")) {
      rows.push({ line: rowStartLine, cells });
    }
    cells = [];
  };

  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === "\n") line++;
        cur += ch;
      }
    } else if (ch === '"' && cur === "") {
      inQuotes = true;
    } else if (ch === ",") {
      endCell();
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      endRow();
      line++;
      rowStartLine = line;
    } else {
      cur += ch;
    }
  }
  if (cur !== "" || cells.length > 0) endRow();
  return rows;
}

export function csvEscape(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}
