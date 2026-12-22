import ExcelJS from 'exceljs';

const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(process.argv[2]);
const ws = wb.getWorksheet('208 ИСП');
const merges = ws.model.merges || [];
function colNum(s) { let n = 0; for (const ch of s) n = n * 26 + ch.charCodeAt(0) - 64; return n; }
function parse(ref) { const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(ref); return { ref, c1: colNum(m[1]), r1: +m[2], c2: colNum(m[3]), r2: +m[4] }; }
const ms = merges.map(parse).filter((m) => m.ref !== undefined);
for (const col of [4, 8, 10, 14, 18, 22, 28]) { // D H J N R V AB
  const covering = ms.filter((m) => m.c1 <= col && m.c2 >= col && m.r1 >= 18 && m.r1 <= 52);
  console.log(`COL ${col}:`, covering.map((m) => `${m.ref}@${ws.getCell(m.r1, m.c1).value}`).join(' ; '));
}
