/**
 * Reads CSV text into rows. A value may be in double quotes, so an address
 * like "House 5, Street 2" stays one value ("" is a quote inside one).
 */
function parseCells(csv: string): { line: number; cells: string[] }[] {
  const text = csv.replace(/^\uFEFF/, ''); // Excel puts a BOM at the start
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let value = '';
  let quoted = false;
  let line = 1;
  let rowLine = 1;

  const endCell = () => {
    cells.push(value.trim());
    value = '';
  };
  const endRow = () => {
    endCell();
    if (cells.some((c) => c !== '')) rows.push({ line: rowLine, cells });
    cells = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\n') line += 1;
    if (quoted) {
      if (ch !== '"') value += ch;
      else if (text[i + 1] === '"') {
        value += '"';
        i += 1;
      } else quoted = false;
    } else if (ch === '"' && value.trim() === '') {
      value = '';
      quoted = true;
    } else if (ch === ',') endCell();
    else if (ch === '\n') {
      endRow();
      rowLine = line;
    } else if (ch !== '\r') value += ch;
  }
  endRow();
  return rows;
}

export interface CsvRow {
  line: number; // line in the file, for error messages
  values: Record<string, string>;
  tooManyValues: boolean; // usually an unquoted comma inside an address
}

/** Rows as objects keyed by the header line; empty when there is no data. */
export function parseCsv(csv: string): CsvRow[] {
  const [header, ...rows] = parseCells(csv);
  if (!header) return [];
  return rows.map(({ line, cells }) => ({
    line,
    values: Object.fromEntries(header.cells.map((h, i) => [h, cells[i] ?? ''])),
    tooManyValues: cells.slice(header.cells.length).some((c) => c !== ''),
  }));
}
