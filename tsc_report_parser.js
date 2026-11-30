const fs = require('fs');
const path = require('path');
const reportPath = path.join(__dirname, 'tsc-global-report.txt');
const text = fs.readFileSync(reportPath, 'utf16le');
const pattern = /^(?<file>.+?)\((?<line>\d+),(?<col>\d+)\):\s+(?<kind>error|warning)\s+(?<code>TS\d+):\s*(?<msg>.*)$/gm;
const items = [...text.matchAll(pattern)];
console.log('diagnostics=', items.length);
console.log('files=', new Set(items.map(m => m.groups.file)).size);
const byCode = {};
for (const m of items) {
  const code = m.groups.code;
  byCode[code] = (byCode[code] || 0) + 1;
}
console.log('codes=');
for (const [code, count] of Object.entries(byCode).sort((a,b) => b[1]-a[1])) {
  console.log(code, count);
}
const byFile = {};
for (const m of items) {
  const file = m.groups.file;
  byFile[file] = (byFile[file] || 0) + 1;
}
console.log('top20=');
for (const [file, count] of Object.entries(byFile).sort((a,b)=>b[1]-a[1]).slice(0,20)) {
  console.log(file, count);
}
const byDir = {};
for (const file of Object.keys(byFile)) {
  const dir = path.dirname(file).replace(/\\/g,'/');
  byDir[dir] = (byDir[dir] || 0) + byFile[file];
}
console.log('dirs=');
for (const [dir, count] of Object.entries(byDir).sort((a,b)=>b[1]-a[1])) {
  console.log(dir, count);
}
console.log('sample=');
for (const m of items.slice(0,12)) {
  console.log(m[0]);
}
