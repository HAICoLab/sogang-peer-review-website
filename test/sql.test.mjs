// Exercises the real course SQL against a local stand-in for Supabase.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDb, sampleClass } from '../dev/db.mjs';
import { parseCsv } from '../site/app/csv.js';
import { assign } from '../site/app/assign.js';

const course = JSON.parse(readFileSync(new URL(`../courses/${process.env.COURSE ?? 'eng2112'}.json`, import.meta.url), 'utf8'));
const sample = sampleClass();
const { rpc, uidOf } = await createDb(course, sample.students);
const read = (uid) => rpc(uid, `${course.prefix}_pr_read`);
const act = (uid, action, payload = {}) => rpc(uid, `${course.prefix}_pr_action`, { action, payload });
const prof = await uidOf('professor@example.com');
const uid = (sn) => uidOf(`s${sn}@example.com`);

const rows = parseCsv(sample.csv);
const teams = new Map(), reviewers = [];
for (const r of rows) {
  const no = Number(r['팀 번호']) || null;
  if (no) { if (!teams.has(no)) teams.set(no, { team_no: no, title: r['프로젝트 Title'], members: [] }); teams.get(no).members.push(r['학번']); }
  reviewers.push({ studentNo: r['학번'], teamId: no });
}
const plan = assign(reviewers, [...teams.keys()], 5).rows.map((x) => ({ reviewer: x.studentNo, team_no: x.teamId, reviewer_no: x.reviewerNo }));
const good = { scores: [4, 4, 2, 3], strengths: ['The problem was clear at 4:10.', 'The demo showed inputs and outputs.'], weaknesses: ['No check against the originals.', 'Only five cases were compared.'] };
const settings = (patch) => act(prof, 'settings', { open: true, review_deadline: null, rebuttal_deadline: null, released: false, ...patch });

test('signed-out and unenrolled callers get nothing', async () => {
  await assert.rejects(read(null), /pr:auth/);
  await assert.rejects(act(null, 'save_review', {}), /pr:auth/);
});

test('only the instructor can run admin actions', async () => {
  const s = await uid('20260001');
  for (const action of ['setup', 'materials', 'settings', 'grade']) await assert.rejects(act(s, action, {}), /pr:auth/);
  assert.equal((await read(s)).admin, undefined);
});

test('setup stores the assignment and refuses self review', async () => {
  const bad = [...plan]; bad[0] = { ...bad[0], reviewer: teams.get(bad[0].team_no).members[0] };
  await assert.rejects(act(prof, 'setup', { teams: [...teams.values()], assignments: bad }));
  const res = await act(prof, 'setup', { teams: [...teams.values()], assignments: plan });
  assert.equal(res.assignments, reviewers.length * 5);
  assert.equal((await read(prof)).admin.teams.length, 12);
});

test('a student sees the names of their own team and of no other', async () => {
  const names = Object.fromEntries(rows.filter((r) => Number(r['팀 번호'])).map((r) => [r['학번'], `Name ${r['학번']}`]));
  await act(prof, 'setup', { teams: [...teams.values()], assignments: plan, names });
  const [no, team] = [...teams.entries()].find(([, x]) => x.members.length > 1);
  const mine = (await read(await uid(team.members[0]))).my_team;
  assert.equal(mine.team_no, no);
  assert.deepEqual(mine.members, team.members.map((sn) => `Name ${sn}`).sort());
  const loner = rows.find((r) => !Number(r['팀 번호']));
  const other = await read(await uid(loner['학번']));
  assert.equal(other.my_team, undefined);
  assert.ok(!JSON.stringify(other).includes('Name '));
});

test('teammates rate each other, and only the instructor reads what was given', async () => {
  const [, team] = [...teams.entries()].find(([, x]) => x.members.length === 3);
  const [a, b, c] = await Promise.all(team.members.map(uid));
  const solo = await uid([...teams.values()].find((x) => x.members.length === 1).members[0]);
  assert.equal((await read(a)).member_eval, undefined, 'hidden until the instructor opens it');
  await assert.rejects(act(a, 'save_member_eval', { items: [] }), /pr:auth/);
  await settings({ open: false, member_open: true });
  assert.equal((await read(solo)).member_eval, undefined, 'a team of one has nobody to rate');
  await assert.rejects(act(solo, 'save_member_eval', { items: [{ key: 1, score: 5 }] }), /pr:auth/);

  const form = (await read(a)).member_eval;
  assert.equal(form.members.length, 3);
  assert.equal(form.members.filter((m) => m.self).length, 1);
  assert.ok(form.members.every((m) => m.name.startsWith('Name ') && m.score === null));
  assert.deepEqual(form.members.map((m) => Object.keys(m).sort()), Array(3).fill(['comment', 'key', 'name', 'score', 'self']), 'a teammate is a name and a position, not a student number');
  const items = (scores) => form.members.map((m, i) => ({ key: m.key, score: scores[i], comment: `note ${scores[i]}` }));
  await assert.rejects(act(a, 'save_member_eval', { items: items([5, 4, 3]).slice(0, 2) }), /pr:member_scores/);
  await assert.rejects(act(a, 'save_member_eval', { items: items([5, 4, 6]) }), /pr:member_scores/);
  await assert.rejects(act(a, 'save_member_eval', { items: items([5, 4, null]) }), /pr:member_scores/);
  await assert.rejects(act(a, 'save_member_eval', { items: [...items([5, 4, 3]).slice(0, 2), { key: 99, score: 3 }] }), /pr:member_scores/);
  await assert.rejects(act(a, 'save_member_eval', { items: items([5, 4, 3]).map((x) => ({ ...x, comment: 'x'.repeat(1001) })) }), /pr:invalid/);
  await act(a, 'save_member_eval', { items: items([5, 4, 1]) });
  await act(a, 'save_member_eval', { items: items([5, 4, 2]) }); // saving again replaces
  assert.deepEqual((await read(a)).member_eval.members.map((m) => m.score), [5, 4, 2]);

  // Nobody but the rater and the instructor can tell what was given.
  for (const other of [b, c, solo]) {
    const seen = await read(other);
    assert.ok(!JSON.stringify(seen).includes('note '), 'a comment reached another student');
    assert.ok((seen.member_eval?.members ?? []).every((m) => m.score === null));
    assert.equal(seen.admin, undefined);
  }
  const all = (await read(prof)).admin.member_evals;
  assert.equal(all.length, 3);
  assert.deepEqual(all.map((e) => [e.rater, e.ratee, e.score, e.comment]), [...team.members].sort().map((sn, i) => [team.members[0], sn, [5, 4, 2][i], `note ${[5, 4, 2][i]}`]));

  await settings({ open: false, member_open: true, member_deadline: '2020-01-01T00:00:00Z' });
  assert.equal((await read(b)).member_eval.closed, true);
  await assert.rejects(act(b, 'save_member_eval', { items: items([3, 3, 3]) }), /pr:closed/);
  await act(prof, 'setup', { teams: [...teams.values()], assignments: plan, reset: true,
    names: Object.fromEntries(rows.filter((r) => Number(r['팀 번호'])).map((r) => [r['학번'], `Name ${r['학번']}`])) });
  assert.equal((await read(prof)).admin.member_evals.length, 0, 'a new team setup clears the evaluations');
  await settings({ open: false });
});

test('every student scores the finalists in order, but never their own team', async () => {
  const n = course.criteria + 1, full = Array(n).fill(4);
  const [a, b, c] = [...teams.keys()];
  const member = await uid(teams.get(a).members[0]), outsider = await uid(teams.get(c).members[0]);
  await assert.rejects(act(member, 'finals', { teams: [a] }), /pr:auth/);
  await assert.rejects(act(prof, 'finals', { teams: [a, a] }), /pr:invalid/);
  await assert.rejects(act(prof, 'finals', { teams: [9999] }), /pr:invalid/);
  await act(prof, 'finals', { teams: [b, a], criteria: n });
  assert.equal((await read(outsider)).finals, undefined, 'hidden until opened');
  await assert.rejects(act(outsider, 'save_final', { team_no: a, scores: full }), /pr:auth/);
  await settings({ open: false, final_open: true });
  const seen = (await read(outsider)).finals;
  assert.deepEqual(seen.teams.map((t) => [t.team_no, t.seq, t.own, t.scores]), [[b, 1, false, null], [a, 2, false, null]]);
  assert.equal((await read(member)).finals.teams.find((t) => t.team_no === a).own, true);
  await assert.rejects(act(member, 'save_final', { team_no: a, scores: full }), /pr:auth/);
  await assert.rejects(act(outsider, 'save_final', { team_no: c, scores: full }), /pr:invalid/, 'not a finalist');
  await assert.rejects(act(outsider, 'save_final', { team_no: a, scores: full.slice(1) }), /pr:scores/);
  await assert.rejects(act(outsider, 'save_final', { team_no: a, scores: [...full.slice(1), 6] }), /pr:scores/);
  await assert.rejects(act(outsider, 'save_final', { team_no: a, scores: [...full.slice(1), null] }), /pr:scores/);
  await act(prof, 'final_team_open', { team_no: a, open: false });
  await assert.rejects(act(outsider, 'save_final', { team_no: a, scores: full }), /pr:team_closed/);
  await act(prof, 'final_team_open', { all: true, open: true });
  await act(outsider, 'save_final', { team_no: a, scores: full });
  await act(outsider, 'save_final', { team_no: a, scores: [...full.slice(1), 5] });
  await act(member, 'save_final', { team_no: b, scores: full });
  assert.deepEqual((await read(outsider)).finals.teams.find((t) => t.team_no === a).scores, [...full.slice(1), 5]);
  // No student learns what another gave; the instructor reads every score with its reviewer.
  const other = JSON.stringify((await read(member)).finals);
  assert.ok(!other.includes(teams.get(c).members[0]));
  assert.equal((await read(member)).finals.teams.find((t) => t.team_no === a).scores, null);
  const admin = (await read(prof)).admin;
  assert.deepEqual(admin.final_teams.map((t) => t.team_no), [b, a]);
  assert.equal(admin.final_reviews.length, 2);
  assert.equal((await read(prof)).finals, undefined);
  // Reordering keeps the scores; dropping a scored team needs reset.
  await act(prof, 'finals', { teams: [a, b] });
  assert.deepEqual((await read(prof)).admin.final_teams.map((t) => [t.team_no, t.seq]), [[a, 1], [b, 2]]);
  assert.equal((await read(prof)).admin.final_reviews.length, 2);
  await assert.rejects(act(prof, 'finals', { teams: [a] }), /pr:has_reviews/);
  await assert.rejects(act(prof, 'finals', { teams: [a, b], criteria: n + 1 }), /pr:has_reviews/);
  await settings({ open: false, final_open: true, final_deadline: new Date(Date.now() - 1000).toISOString() });
  await assert.rejects(act(outsider, 'save_final', { team_no: a, scores: full }), /pr:closed/);
  assert.equal((await read(outsider)).finals.closed, true);
  await act(prof, 'finals', { teams: [], reset: true });
  assert.equal((await read(prof)).admin.final_reviews.length, 0);
  await settings({ open: false });
});

test('assignments stay hidden until the instructor opens the review', async () => {
  const s = await uid('20260001');
  assert.equal((await read(s)).assignments.length, 0);
  const anyId = (await read(prof)).admin.reviews.find((r) => r.reviewer === '20260001').id;
  await assert.rejects(act(s, 'save_review', { assignment_id: anyId, submit: false, ...good }), /pr:closed/);
  await settings({});
  const mine = (await read(s)).assignments;
  assert.equal(mine.length, 5);
  assert.ok(mine.every((a) => a.team_no !== 1), 'own team is never assigned');
});

test('a student without a team and one not yet registered are both assigned', async () => {
  assert.equal((await read(await uid('20269998'))).assignments.length, 5);
  assert.equal((await read(prof)).admin.reviews.filter((r) => r.reviewer === '20269999').length, 5);
});

test('a team closed for review cannot be reviewed until the instructor opens it', async () => {
  const s = await uid('20260001');
  const [a] = (await read(s)).assignments;
  await assert.rejects(act(s, 'team_open', { team_no: a.team_no, open: false }), /pr:auth/);
  await act(prof, 'team_open', { team_no: a.team_no, open: false });
  const now = (await read(s)).assignments;
  assert.equal(now.find((x) => x.id === a.id).locked, true);
  assert.equal(now.filter((x) => x.locked).length, 1, 'only that team is closed');
  await assert.rejects(act(s, 'save_review', { assignment_id: a.id, submit: false, ...good }), /pr:team_closed/);
  await act(prof, 'team_open', { all: true, open: false });
  assert.equal((await read(s)).assignments.every((x) => x.locked), true);
  await act(prof, 'team_open', { all: true, open: true });
  assert.equal((await read(s)).assignments.some((x) => x.locked), false);
  assert.equal((await act(s, 'save_review', { assignment_id: a.id, submit: false, ...good })).status, 'draft');
});

test('drafts save freely, submission enforces the rules', async () => {
  const s = await uid('20260001');
  const [a] = (await read(s)).assignments;
  const save = (patch, submit) => act(s, 'save_review', { assignment_id: a.id, submit, ...good, ...patch });
  assert.equal((await save({ scores: [4, null, null, null], strengths: ['x', ''] }, false)).status, 'draft');
  await assert.rejects(save({ scores: [4, null, 2, 3] }, true), /pr:scores/);
  await assert.rejects(save({ scores: [4, 6, 2, 3] }, true), /pr:scores/);
  await assert.rejects(save({ scores: [4, 4, 2] }, true), /pr:scores/);
  await assert.rejects(save({ strengths: [...good.strengths.slice(0, course.minItems - 1), ''] }, true), /pr:length/); // one point short of the course's minimum
  await assert.rejects(save({ weaknesses: ['too short', good.weaknesses[1]] }, true), /pr:length/);
  await assert.rejects(save({ strengths: ['x'.repeat(201), good.strengths[1]] }, true), /pr:length/);
  await assert.rejects(save({ strengths: Array(5).fill(good.strengths[0]) }, true), /pr:length/);
  assert.equal((await save({ strengths: [...good.strengths, '  '] }, true)).status, 'submitted');
  const after = (await read(s)).assignments[0];
  assert.deepEqual(after.strengths, good.strengths, 'blank points are dropped on submit');
  // an autosave arriving after submission must not turn it back into a draft
  assert.equal((await save({ strengths: ['', ''] }, false)).status, 'submitted');
  assert.deepEqual((await read(s)).assignments[0].strengths, good.strengths);
});

test('a student cannot write a review assigned to someone else', async () => {
  const other = (await read(prof)).admin.reviews.find((r) => r.reviewer !== '20260002');
  await assert.rejects(act(await uid('20260002'), 'save_review', { assignment_id: other.id, submit: true, ...good }), /pr:auth/);
});

test('the reviewed team sees reviews only after release, with no trace of the reviewer', async () => {
  const s = await uid('20260001');
  const a = (await read(s)).assignments[0];
  const member = await uid(teams.get(a.team_no).members[0]);
  assert.equal((await read(member)).team, undefined);
  await assert.rejects(act(member, 'save_rebuttal', { items: [{ pos: 1, reviewer_no: 1, body: 'x' }] }), /pr:auth/);
  await settings({ released: true });
  const view = await read(member);
  assert.equal(view.team.reviews.length, 1);
  assert.deepEqual(Object.keys(view.team.reviews[0]).sort(), ['reviewer_no', 'scores', 'strengths', 'weaknesses']);
  const text = JSON.stringify(view);
  for (const leak of ['20260001', 's20260001@example.com', s, a.id]) assert.ok(!text.includes(leak), `leaked ${leak}`);
});

test('rebuttals are saved for the team and reach only the instructor', async () => {
  const a = (await read(await uid('20260001'))).assignments[0];
  const member = await uid(teams.get(a.team_no).members[0]);
  const no = (await read(member)).team.reviews[0].reviewer_no;
  await act(member, 'save_rebuttal', { items: [{ pos: 1, reviewer_no: no, body: 'We agree and will add cases.' }, { pos: 2, reviewer_no: 99, body: '' }] });
  assert.equal((await read(member)).team.rebuttals[0].body, 'We agree and will add cases.');
  assert.equal((await read(prof)).admin.rebuttals.length, 1);
  assert.equal(JSON.stringify(await read(await uid('20260001'))).includes('We agree'), false);
});

test('an invalidated review disappears from the team view', async () => {
  const a = (await read(await uid('20260001'))).assignments[0];
  const member = await uid(teams.get(a.team_no).members[0]);
  await act(prof, 'grade', { assignment_id: a.id, invalid: true, invalid_reason: 'no specifics', diligence: 1, admin_note: '' });
  assert.equal((await read(member)).team.reviews.length, 0);
  const row = (await read(prof)).admin.reviews.find((r) => r.id === a.id);
  assert.equal(row.invalid, true); assert.equal(row.diligence, 1);
});

test('deadlines close reviews and rebuttals', async () => {
  const s = await uid('20260001');
  const a = (await read(s)).assignments[1];
  await settings({ released: true, review_deadline: '2020-01-01T00:00:00Z', rebuttal_deadline: '2020-01-02T00:00:00Z' });
  await assert.rejects(act(s, 'save_review', { assignment_id: a.id, submit: true, ...good }), /pr:closed/);
  const member = await uid(teams.get((await read(s)).assignments[0].team_no).members[0]);
  await assert.rejects(act(member, 'save_rebuttal', { items: [{ pos: 1, reviewer_no: 1, body: 'late' }] }), /pr:closed/);
  assert.equal((await read(s)).settings.review_closed, true);
});

test('the instructor sees each team member with their name', async () => {
  const roster = (await read(prof)).admin.roster;
  const onTeam = roster.filter((r) => r.team_no != null);
  assert.ok(onTeam.length > 0 && onTeam.every((r) => typeof r.name === 'string' && r.name.length > 0));
});

test('materials accept only web links, and setup will not silently wipe reviews', async () => {
  await assert.rejects(act(prof, 'materials', { rows: [{ team_no: 1, youtube_url: 'javascript:alert(1)' }] }), /pr:invalid/);
  await act(prof, 'materials', { rows: [{ team_no: 1, youtube_url: 'https://youtu.be/abcdefghijk', report_url: null, slides_url: null }] });
  assert.equal((await read(prof)).admin.teams[0].youtube_url, 'https://youtu.be/abcdefghijk');
  await assert.rejects(act(prof, 'materials', { rows: [{ team_no: 1, code_url: 'ftp://example.com/repo' }] }), /pr:invalid/);
  await act(prof, 'materials', { rows: [{ team_no: 1, youtube_url: 'https://youtu.be/abcdefghijk', code_url: 'https://github.com/example/repo' }] });
  assert.equal((await read(prof)).admin.teams[0].code_url, 'https://github.com/example/repo');
  await assert.rejects(act(prof, 'setup', { teams: [...teams.values()], assignments: plan }), /pr:has_reviews/);
  await act(prof, 'setup', { teams: [...teams.values()], assignments: plan, reset: true });
  assert.equal((await read(prof)).admin.reviews.every((r) => r.status === 'none'), true);
  assert.equal((await read(prof)).admin.teams[0].youtube_url, 'https://youtu.be/abcdefghijk', 'materials survive a new assignment');
});

test('running the install SQL again keeps the data', async () => {
  const { db } = await createDb(course, []);
  const { render } = await import('../sql/build.mjs');
  await db.exec(render(course));
});

test('every DELETE and UPDATE has a WHERE clause (Supabase rejects them otherwise)', async () => {
  const { readFile } = await import('node:fs/promises');
  const sql = await readFile(new URL('../sql/template.sql', import.meta.url), 'utf8');
  const statements = sql.split(';').map((s) => s.slice(s.search(/\b(delete from|update)\s+\{\{schema\}\}/i))).filter((s) => /^(delete from|update)\s/i.test(s));
  assert.ok(statements.length >= 6, 'found the statements');
  for (const s of statements) assert.match(s, /\bwhere\b/i, s.split('\n')[0]);
});
