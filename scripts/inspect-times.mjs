import ExcelJS from 'exceljs';
import { cellText } from '../src/schedule.js';

const [file, sheetName] = process.argv.slice(2);
const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(file);
const ws = wb.getWorksheet(sheetName);

function colName(n) { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
function dumpCol(col) {
  const out = [];
  for (let r = 15; r <= 52; r++) {
    const t = cellText(ws.getCell(r, col).value);
    if (t) out.push(`r${r}:${t}`);
  }
  return out.join(' | ');
}
console.log('C (Пн время):', dumpCol(3));
console.log('I (Вт время):', dumpCol(9));
console.log('AA (Сб время):', dumpCol(27));
console.log('Z (Сб пара):', dumpCol(26));
console.log('B (Пн пара):', dumpCol(2));
console.log('H (Вт пара):', dumpCol(8));
console.log('weekday names & times in raw sheet:');
for (let c = 1; c <= 31; c++) {
  const v = cellText(ws.getCell(15, c).value);
  if (v) process.stdout.write(`${colName(c)}15=${v}; `);
}
console.log();
