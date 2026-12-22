import ExcelJS from 'exceljs';
import { cellText } from '../src/schedule.js';

const [file, sheetName] = process.argv.slice(2);
const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(file);
const ws = wb.getWorksheet(sheetName);
const merges = (ws.model.merges || []).map((r) => {
  const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(r);
  const cn = (s) => { let n = 0; for (const ch of s) n = n * 26 + ch.charCodeAt(0) - 64; return n; };
  return { ref: r, c1: cn(m[1]), r1: +m[2], c2: cn(m[3]), r2: +m[4] };
});
console.log('MERGES in D (col 4) rows 18-45:');
console.log(merges.filter((m) => m.c1 <= 4 && m.c2 >= 4 && m.r1 >= 18 && m.r1 <= 45).map((m) => `${m.ref}@${JSON.stringify(cellText(ws.getCell(m.r1, m.c1).value)).slice(0, 40)}`).join('\n'));
console.log('\nRAW day col D rows 18-45:');
for (let r = 18; r <= 45; r++) {
  const v = cellText(ws.getCell(r, 4).value);
  if (v) console.log(`r${r}: ${JSON.stringify(v).slice(0, 60)}`);
}
console.log('\nMERGES in B (col 2) rows 18-45:');
console.log(merges.filter((m) => m.c1 <= 2 && m.c2 >= 2 && m.r1 >= 18 && m.r1 <= 45).map((m) => `${m.ref}@${JSON.stringify(cellText(ws.getCell(m.r1, m.c1).value)).slice(0, 30)}`).join('\n'));
