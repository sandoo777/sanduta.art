import re
import collections
from pathlib import Path

report = Path('tsc-global-report.txt')
text = report.read_text(encoding='utf-8', errors='replace')
pattern = re.compile(r'^(?P<file>.+?)\((?P<line>\d+),(?P<col>\d+)\):\s+(?P<kind>error|warning)\s+(?P<code>TS\d+):\s*(?P<msg>.*)$', re.M)
items = list(pattern.finditer(text))
print('diagnostics=', len(items))
print('files=', len({m.group('file') for m in items}))
by_code = collections.Counter(m.group('code') for m in items)
print('codes=')
for code, count in by_code.most_common():
    print(code, count)
by_file = collections.Counter(m.group('file') for m in items)
print('top20=')
for file, count in by_file.most_common(20):
    print(file, count)
by_dir = collections.Counter(str(Path(f).parent.as_posix()) for f in by_file)
print('dirs=')
for d, count in by_dir.most_common():
    print(d, count)
print('sample=')
for m in items[:12]:
    print(m.group(0))
