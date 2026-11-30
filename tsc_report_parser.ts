import fs from 'fs';
import path from 'path';

const reportPath = path.join(process.cwd(), 'tsc-global-report.txt');
const buffer = fs.readFileSync(reportPath);
const text = buffer[0] === 0xff && buffer[1] === 0xfe
  ? buffer.toString('utf16le')
  : buffer.toString('utf8');
const pattern = /^(.+?)\((\d+),(\d+)\):\s+(error|warning)\s+(TS\d+):\s*(.*)$/gm;
const items = [...text.matchAll(pattern)];
console.log('diagnostics=', items.length);
console.log('files=', new Set(items.map((m) => m[1])).size);
const byCode = new Map<string, number>();
for (const m of items) {
  const code = m[5];
  byCode.set(code, (byCode.get(code) ?? 0) + 1);
}
console.log('codes=');
for (const [code, count] of [...byCode.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(code, count);
}
const byFile = new Map<string, number>();
for (const m of items) {
  const file = m[1];
  byFile.set(file, (byFile.get(file) ?? 0) + 1);
}
console.log('top20=');
for (const [file, count] of [...byFile.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20)) {
  console.log(file, count);
}
const byDir = new Map<string, number>();
for (const [file, count] of byFile.entries()) {
  const dir = path.dirname(file).replace(/\\/g, '/');
  byDir.set(dir, (byDir.get(dir) ?? 0) + count);
}
console.log('dirs=');
for (const [dir, count] of [...byDir.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(dir, count);
}
console.log('sample=');
for (const m of items.slice(0, 12)) {
  console.log(m[0]);
}
