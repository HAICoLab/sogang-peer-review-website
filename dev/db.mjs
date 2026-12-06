// In-memory database for local work: the stand-in base schema, the course's real
// peer review SQL, and a class of accounts.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { render } from '../sql/build.mjs';

export async function createDb(course, students) {
  const db = new PGlite();
  await db.exec(readFileSync(new URL('./base.sql', import.meta.url), 'utf8').replaceAll('{{schema}}', course.schema));
  await db.exec(render(course));
  const add = async (studentNumber, email, role, displayId, registered = true) => {
    await db.query(`insert into ${course.schema}.roster (student_number, role) values ($1, $2)`, [studentNumber, role]);
    if (!registered) return;
    const { rows: [u] } = await db.query('insert into auth.users (email) values ($1) returning id', [email]);
    await db.query(`insert into ${course.schema}.profiles (id, display_id, student_number, role) values ($1, $2, $3, $4)`, [u.id, displayId, studentNumber, role]);
    await db.query(`update ${course.schema}.roster set claimed_by = $1 where student_number = $2`, [u.id, studentNumber]);
  };
  await add('professor', 'professor@example.com', 'admin', 0);
  let n = 0;
  for (const s of students) await add(s.studentNumber, s.email, 'student', ++n, s.registered !== false);

  // Runs one RPC as the given account, the way Supabase does for a signed-in request.
  const rpc = (uid, fn, args = {}) => db.transaction(async (tx) => {
    if (!/^\w+$/.test(fn)) throw new Error('bad function');
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid ?? '']);
    const named = Object.keys(args).map((k, i) => `${k} => $${i + 1}`);
    const values = Object.values(args).map((v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v));
    const { rows } = await tx.query(`select public.${fn}(${named.join(', ')}) as result`, values);
    return rows[0].result;
  });
  const uidOf = async (email) => (await db.query('select id from auth.users where email = $1', [email])).rows[0]?.id ?? null;
  return { db, rpc, uidOf };
}

// A made-up class: 12 teams of 1 to 3, one student without a team, one not yet registered.
export function sampleClass() {
  const students = [], rows = [['팀 번호', '학번', '이름', '프로젝트 Title']];
  const sizes = [3, 1, 2, 1, 3, 2, 1, 1, 2, 1, 3, 2];
  let n = 0;
  sizes.forEach((size, i) => {
    for (let k = 0; k < size; k++) {
      const sn = String(20260001 + n++);
      students.push({ studentNumber: sn, email: `s${sn}@example.com` });
      rows.push([i + 1, sn, `Student ${n}`, `Sample project ${i + 1}`]);
    }
  });
  students.push({ studentNumber: '20269998', email: 's20269998@example.com' });
  rows.push(['', '20269998', 'No Team', '']);
  students.push({ studentNumber: '20269999', email: 's20269999@example.com', registered: false });
  rows.push(['', '20269999', 'Not Registered', '']);
  return { students, csv: rows.map((r) => r.join(',')).join('\n') + '\n' };
}
