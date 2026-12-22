// CineForge v20: every automatic check in one command, run BEFORE a Fable review (CLAUDE.md "Review budget").
// Fable's v19 blockers (lens under the hem, ghosts at cuts, toe in the trunk, inside-out meshes) were all found by checks
// in the end; running them first means the director spends its pass on what only a director can see.
//
//   node tools/preflight.mjs scenes/<film> [--only name,name] [--timeout 900]
//
// Always: loadcheck (the scene builds without errors) and evalprofile (animation cost per shot; flags shots over 10 ms).
// Then every line of scenes/<film>/preflight.txt:   name | command | regex that marks a failure (optional)
//   (fields are separated by ' | ' with spaces; a | without spaces inside the regex is alternation)
//   {scene} in the command is replaced by the scene folder. Lines starting with # are comments.
// Logs go to scenes/<film>/out/preflight_<stamp>/<name>.txt; a summary table is printed. Exit 1 if anything is flagged.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : args[i + 1]; };
const scene = args[0]; if (!scene || !fs.existsSync(path.join(scene, 'film.js'))) { console.log('usage: node tools/preflight.mjs scenes/<film>'); process.exit(2); }
const root = path.resolve(import.meta.dirname, '..');
const rel = path.relative(root, path.resolve(scene)); const limit = +opt('timeout', 900) * 1000;
const only = opt('only', null)?.split(',');
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const LOG = path.join(root, rel, 'out', `preflight_${stamp}`); fs.mkdirSync(LOG, { recursive: true });

const checks = [
  { name: 'loadcheck', cmd: `node tools/loadcheck.mjs ${rel} 600000`, fail: /NOT ready|\[pageerror\]/ },
  // animation cost is a speed matter, not a picture defect: reported as WARN, never blocks the review
  { name: 'evalprofile', cmd: `node tools/evalprofile.mjs ${rel}`, warnOnly: true, judge: (out) => { const slow = [...out.matchAll(/(\w+):([\d.]+)/g)].filter((m) => +m[2] > 10).map((m) => `${m[1]} ${m[2]} ms`);
    return slow.length ? `${slow.length} shot(s) over 10 ms (worst ${slow.sort((a, b) => parseFloat(b.split(' ')[1]) - parseFloat(a.split(' ')[1]))[0]})` : null; } },
];
const list = path.join(root, rel, 'preflight.txt');
if (fs.existsSync(list)) for (const line of fs.readFileSync(list, 'utf8').split('\n')) {
  if (!line.trim() || line.trim().startsWith('#')) continue;
  const parts = line.split(' | '); const name = parts[0].trim(), cmd = (parts[1] || '').trim(), re = parts.slice(2).join(' | ').trim();  // ' | ' separates fields; a bare | inside the regex is alternation
  checks.push({ name, cmd: cmd.replaceAll('{scene}', rel), fail: re ? new RegExp(re, 'm') : null });
}

const run = (c) => new Promise((res) => {
  const t0 = Date.now(); const p = spawn(c.cmd, { cwd: root, shell: true }); let out = '';
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
  const timer = setTimeout(() => { out += `\n[preflight] timeout after ${limit / 1000} s`; p.kill('SIGKILL'); }, limit);
  p.on('close', (code) => { clearTimeout(timer); res({ out, code, sec: (Date.now() - t0) / 1000 }); });
});

const rows = []; let flagged = 0; const T0 = Date.now();
for (const c of checks) {
  if (only && !only.includes(c.name)) continue;
  process.stdout.write(`${c.name.padEnd(12)} … `);
  const r = await run(c); fs.writeFileSync(path.join(LOG, `${c.name}.txt`), `$ ${c.cmd}\n${r.out}`);
  let why = null;
  if (/\[preflight\] timeout/.test(r.out)) why = 'timed out';
  else if (r.code !== 0) why = `exit code ${r.code}`;
  else if (c.judge) why = c.judge(r.out);
  else if (c.fail) { const hits = r.out.split('\n').filter((l) => c.fail.test(l)); if (hits.length) why = `${hits.length} line(s): ${hits[0].trim().slice(0, 140)}`; }
  const tag = !why ? 'pass' : c.warnOnly && r.code === 0 ? 'WARN' : 'FLAG';
  if (tag === 'FLAG') flagged++;
  rows.push([c.name, r.sec.toFixed(0) + ' s', tag === 'pass' ? 'pass' : `${tag} ${why}`]);
  console.log(`${r.sec.toFixed(0)} s  ${tag === 'pass' ? 'pass' : `${tag}  ${why}`}`);
}
console.log(`\n${rows.length} checks in ${((Date.now() - T0) / 1000).toFixed(0)} s, ${flagged} flagged. Logs: ${LOG}`);
console.log(flagged ? 'Fix the flagged checks before the Fable review.' : 'All checks pass: ready for the Fable review.');
process.exit(flagged ? 1 : 0);
