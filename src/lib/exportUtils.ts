import * as XLSX from 'xlsx';

export function exportToCsv(filename: string, rows: Array<Record<string, string | number>>): void {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const escape = (v: string | number) => {
    const s = String(v ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const csv = [
    headers.join(','),
    ...rows.map((r) => headers.map((h) => escape(r[h])).join(',')),
  ].join('\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportToExcel(
  filename: string,
  sheetName: string,
  rows: Array<Record<string, string | number>>
): void {
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export interface ParsedStatementRow {
  date: string;
  description: string;
  reference: string;
  amount: number;
}

function normalizeDate(val: unknown): string {
  if (typeof val === 'number' && val > 25000 && val < 60000) {
    // Excel serial date
    const utcDays = Math.floor(val - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    return d.toISOString().slice(0, 10);
  }
  const s = String(val ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy) {
    const [, d, m, y] = dmy;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  return new Date().toISOString().slice(0, 10);
}

function normalizeNumber(val: unknown): number {
  if (typeof val === 'number') return val;
  const cleaned = String(val ?? '')
    .replace(/\s+/g, '')
    .replace(/[^0-9.,\-]/g, '')
    .replace(',', '.');
  const num = parseFloat(cleaned);
  return Number.isFinite(num) ? num : 0;
}

export async function parseBankStatementFile(file: File): Promise<ParsedStatementRow[]> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

  const results: ParsedStatementRow[] = [];
  for (const row of jsonRows) {
    const keys = Object.keys(row);
    const find = (re: RegExp) => {
      const k = keys.find((key) => re.test(key.toLowerCase()));
      return k ? row[k] : '';
    };

    const dateRaw = find(/date|jour|val/);
    const descRaw = find(/desc|libell|label|memo|detail|narr|particular/);
    const refRaw = find(/ref|cheq|piece|num|id/);
    const amountRaw = find(/amount|montant|value|solde/);
    const debitRaw = find(/debit|débit|out|retrait|sortie/);
    const creditRaw = find(/credit|crédit|in|depot|dépôt|entree|entrée/);

    let amount = 0;
    if (amountRaw !== '' && amountRaw !== undefined) {
      amount = normalizeNumber(amountRaw);
    } else {
      const dr = Math.abs(normalizeNumber(debitRaw));
      const cr = Math.abs(normalizeNumber(creditRaw));
      amount = cr - dr;
    }

    const description = String(descRaw || refRaw || 'Bank Statement Line').trim().slice(0, 300);
    if (!description || amount === 0) continue;

    results.push({
      date: normalizeDate(dateRaw),
      description,
      reference: String(refRaw ?? '').trim().slice(0, 60),
      amount,
    });
  }
  return results;
}
