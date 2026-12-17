import { readFileSync } from 'node:fs';
import { parseReference } from '../src/engine/citationParser';
const rows = JSON.parse(readFileSync(process.argv[2], 'utf8'));
for (const r of rows.slice(0, +(process.argv[3] || 30))) { const p = parseReference(r.text); console.log(JSON.stringify({ t: r.text.slice(0, 110), a: p.authors.slice(0, 60), y: p.year, ti: p.title.slice(0, 70) })); }
