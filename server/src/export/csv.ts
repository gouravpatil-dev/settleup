/**
 * Minimal RFC 4180 CSV writer. No dependency needed for writing.
 *
 * Text cells are also guarded against "CSV injection": a cell that
 * starts with = + - @ (or a tab / carriage return) is treated as a
 * formula by Excel, Google Sheets and LibreOffice, so a description
 * like `=HYPERLINK(...)` typed by another group member could run when
 * you open the export. Such cells get a leading apostrophe, which
 * spreadsheets show as plain text. Numbers are written as numbers.
 */

export type CsvCell = string | number | null | undefined;

const FORMULA_START = /^[=+\-@\t\r]/;

export function escapeCsvCell(value: CsvCell): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return String(value);
  const text = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Rows joined with CRLF, starting with a UTF-8 byte order mark so
 * Excel reads names like "Zoë" and the ₹ sign correctly.
 */
export function toCsv(rows: CsvCell[][]): string {
  return "\uFEFF" + rows.map((row) => row.map(escapeCsvCell).join(",")).join("\r\n") + "\r\n";
}

/** Minor units (paise) as a plain decimal: 123456 → "1234.56". */
export function formatAmount(minorUnits: number): string {
  const sign = minorUnits < 0 ? "-" : "";
  const abs = Math.abs(minorUnits);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

export function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "group"
  );
}
