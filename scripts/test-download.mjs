import fs from 'node:fs';
import { downloadPublicXlsx } from '../src/mailru.js';

const url = process.argv[2];
const out = process.argv[3];
const log = process.argv[4] || '';
try {
  const buf = await downloadPublicXlsx(url);
  if (out) fs.writeFileSync(out, buf);
  if (log) fs.writeFileSync(log, `OK ${buf.length} ${buf.slice(0, 2).toString()}`);
  console.log('OK', buf.length);
} catch (err) {
  if (log) fs.writeFileSync(log, `ERR ${err.message}`);
  console.error('ERR', err.message);
  process.exitCode = 1;
}
