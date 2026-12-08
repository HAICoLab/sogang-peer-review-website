// Local test server: serves site/ and stands in for Supabase with an in-memory database.
// Usage: node dev/server.mjs [--port 8787] [--roster path/to/roster.csv] [--ready [--materials path/to/materials.csv]]
// With --roster, accounts are created for the student numbers in that file (emails are made up).
// Nothing here touches the real Supabase project.
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { createDb, sampleClass } from './db.mjs';
import { parseCsv, pick } from '../site/app/csv.js';

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const port = Number(arg('--port', 8787));
const course = JSON.parse(readFileSync(new URL(`../courses/${arg('--course', 'eng2112')}.json`, import.meta.url), 'utf8'));
const rosterPath = arg('--roster', null);

let students, labels = new Map();
if (rosterPath) {
  students = parseCsv(readFileSync(rosterPath, 'utf8')).map((r) => {
    const sn = pick(r, '학번', 'student_number');
    labels.set(`s${sn}@example.com`, `${pick(r, '팀 번호', 'team_no') ? `${pick(r, '팀 번호', 'team_no')}팀` : '팀 없음'} · ${pick(r, '이름', 'name')} (${sn})`);
    return { studentNumber: sn, email: `s${sn}@example.com` };
  });
} else {
  const sample = sampleClass();
  students = sample.students;
  mkdirSync('private', { recursive: true });
  writeFileSync('private/sample-roster.csv', sample.csv);
  console.log('Sample roster for the admin setup step: private/sample-roster.csv');
}
const { rpc, uidOf } = await createDb(course, students);

// --ready: start with teams assigned and the review open, so student pages can be tried at once.
if (process.argv.includes('--ready')) {
  const { assign } = await import('../site/app/assign.js');
  const rows = parseCsv(rosterPath ? readFileSync(rosterPath, 'utf8') : sampleClass().csv);
  const teams = new Map(), reviewers = [];
  for (const r of rows) {
    const sn = pick(r, '학번', 'student_number'), no = Number(pick(r, '팀 번호', 'team_no')) || null;
    if (no) {
      if (!teams.has(no)) teams.set(no, { team_no: no, title: pick(r, '프로젝트 Title', 'title'), members: [] });
      teams.get(no).members.push(sn);
    }
    reviewers.push({ studentNo: sn, teamId: no });
  }
  const assignments = assign(reviewers, [...teams.keys()], 5).rows.map((x) => ({ reviewer: x.studentNo, team_no: x.teamId, reviewer_no: x.reviewerNo }));
  const prof = await uidOf('professor@example.com');
  const act = (action, payload) => rpc(prof, `${course.prefix}_pr_action`, { action, payload });
  const names = Object.fromEntries(rows.filter((r) => Number(pick(r, '팀 번호', 'team_no'))).map((r) => [pick(r, '학번', 'student_number'), pick(r, '이름', 'name')]));
  await act('setup', { teams: [...teams.values()], assignments, names });
  await act('settings', { open: true, review_deadline: '2026-12-10T14:59:00Z', rebuttal_deadline: '2026-12-12T14:59:00Z', released: false });
  const materialsPath = arg('--materials', null); // team_no,youtube_url,report_url,slides_url
  if (materialsPath) {
    const items = parseCsv(readFileSync(materialsPath, 'utf8')).map((r) => ({ team_no: Number(r.team_no), youtube_url: r.youtube_url || null, report_url: r.report_url || null, slides_url: r.slides_url || null, code_url: r.code_url || null }));
    await act('materials', { rows: items });
  }
  console.log(`Ready: ${teams.size} teams, ${assignments.length} reviews assigned, review open.`);
}
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };
const root = new URL('../site/', import.meta.url).pathname;

const body = (req) => new Promise((resolve) => { let s = ''; req.on('data', (c) => (s += c)); req.on('end', () => resolve(s ? JSON.parse(s) : {})); });
const json = (res, code, value) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(value)); };

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/__dev/ping') return json(res, 200, { ok: true });
    if (url.pathname === '/__dev/users') {
      return json(res, 200, [{ email: 'professor@example.com', label: '교수자 (관리자)' },
        ...students.filter((s) => s.registered !== false).map((s) => ({ email: s.email, label: labels.get(s.email) ?? s.studentNumber }))]);
    }
    if (url.pathname === '/__dev/login') {
      const { email } = await body(req);
      const token = await uidOf(email);
      return token ? json(res, 200, { email, token }) : json(res, 401, { error: 'pr:signin' });
    }
    if (url.pathname === '/__dev/rpc') {
      const { fn, args, token } = await body(req);
      try { return json(res, 200, await rpc(token, fn, args)); }
      catch (e) { return json(res, 400, { error: e.message }); }
    }
    let path = normalize(decodeURIComponent(url.pathname));
    if (path.endsWith('/')) path += 'index.html';
    const file = join(root, path);
    if (!file.startsWith(root)) throw new Error('outside root');
    const content = readFileSync(file); // read first, so a missing file is answered with a clean 404
    res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(content);
  } catch { if (!res.headersSent) res.writeHead(404); res.end('Not found'); }
}).listen(port, () => console.log(`http://localhost:${port}/${course.prefix}/`));
