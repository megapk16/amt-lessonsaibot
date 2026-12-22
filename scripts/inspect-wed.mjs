import ExcelJS from 'exceljs';
import { cellText } from '../src/schedule.js';

const [file, sheetName] = process.argv.slice(2);
const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(file);
const ws = wb.getWorksheet(sheetName);

function colName(n) { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }

const merges = (ws.model.merges || []).map((r) => {
  const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(r);
  const cn = (s) => { let n = 0; for (const ch of s) n = n * 26 + ch.charCodeAt(0) - 64; return n; };
  return { ref: r, c1: cn(m[1]), r1: +m[2], c2: cn(m[3]), r2: +m[4] };
});

// Для среды (колонка N=14) показать строки 18-36: значения по колонкам N..Q + кто в какой merge
for (let r = 18; r <= 36; r++) {
  const parts = [];
  for (const c of [2, 3, 14, 15, 16, 17]) {
    const v = cellText(ws.getCell(r, c).value);
    if (v) parts.push(`${colName(c)}${r}=${JSON.stringify(v.slice(0, 30))}`);
  }
  const mg = merges.filter((m) => m.r1 <= r && m.r2 >= r && m.c1 <= 14 && m.c2 >= 14).map((m) => m.ref);
  console.log(`r${r}: ${parts.join(' | ')}  ${mg.length ? 'MERGE=' + mg.join(',') : ''}`);
}
