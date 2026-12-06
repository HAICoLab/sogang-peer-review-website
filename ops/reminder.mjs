// Sends the review reminder to every student who has not submitted all assigned reviews.
// Run by .github/workflows/reminder.yml on the deadline day. The log is public, so it carries
// counts only: names and addresses go only into the mails themselves and the instructor's summary.
//
// Environment: DATABASE_URL, GMAIL_USER, GMAIL_APP_PASSWORD, REMINDER_DATE (YYYY-MM-DD, KST),
// REMINDER_NAMES (optional JSON: student number -> name), DRY_RUN (1 = count only, show = print mails locally,
// self = send one sample to the sending account only).
import pg from 'pg';
import nodemailer from 'nodemailer';
import { readFileSync } from 'node:fs';

const course = JSON.parse(readFileSync(new URL(`../courses/${process.env.COURSE ?? 'eng2112'}.json`, import.meta.url), 'utf8'));
const site = `https://haicolab.sogang.ac.kr/sogang-peer-review-website/${course.prefix}/`;
const dry = process.env.DRY_RUN ?? '';
const kst = new Date(Date.now() + 9 * 3600 * 1000);
const today = kst.toISOString().slice(0, 10), hour = kst.getUTCHours();
const names = JSON.parse(process.env.REMINDER_NAMES || '{}');

if (!dry && today !== process.env.REMINDER_DATE) { console.log(`Not the reminder date (${today}); nothing sent.`); process.exit(0); }
if (!dry && hour >= 18) { console.log('Too late in the day; nothing sent.'); process.exit(0); }

const db = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await db.connect();
const s = course.schema;
const settings = (await db.query(`select open, review_deadline, now() > review_deadline as closed from ${s}.pr_settings`)).rows[0];
const rows = (await db.query(`
  select a.reviewer, u.email,
    count(*)::int as assigned,
    count(*) filter (where r.status = 'submitted')::int as submitted,
    count(*) filter (where r.status = 'draft')::int as drafts
  from ${s}.pr_assignments a
  join ${s}.profiles p on p.student_number = a.reviewer
  join auth.users u on u.id = p.id
  left join ${s}.pr_reviews r on r.assignment_id = a.id
  group by a.reviewer, u.email
  having count(*) filter (where r.status = 'submitted') < count(*)
  order by a.reviewer`)).rows;
await db.end();

if (!settings.open || settings.closed) { console.log('The review is not open; nothing sent.'); process.exit(0); }
const deadline = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(settings.review_deadline);
const asOf = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', hour: 'numeric', minute: '2-digit' }).format(new Date());
const dueToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(settings.review_deadline) === today;

const subject = `[Linguistics with AI / ${course.course}] Reminder: Peer Review Due ${dueToday ? 'Tonight' : deadline.split(' at ')[0]}, 11:59 PM`;
const body = (r) => `Dear ${names[r.reviewer] ?? 'student'},

This is a reminder that the peer review closes ${dueToday ? 'tonight, ' : 'on '}${deadline.replace(' at ', ', at ')} (KST).

Your status as of ${asOf} today: ${r.submitted} of ${r.assigned} reviews submitted.
${r.drafts ? `${r.drafts} more saved as a draft but not submitted. Drafts do not count. Open each one and click "Submit review".\n` : ''}
Site: ${site}
Your sign-in email: ${r.email}
If you do not remember your password, click "Forgot your password?" on the sign-in page.

Nothing can be saved or submitted after the deadline, and reviews that are not submitted by then cannot be counted toward your individual grade.

If you have finished since ${asOf}, please disregard this message. If you have trouble signing in, reply to this email.

Best regards,
Yoonseok Heo
`;

console.log(`${rows.length} students have not submitted every review (${rows.filter((r) => r.submitted === 0).length} have submitted none).`);
if (dry) {
  if (dry === 'show' && !process.env.GITHUB_ACTIONS) {
    for (const r of rows) console.log(`  ${names[r.reviewer] ?? r.reviewer} <${r.email}> ${r.submitted}/${r.assigned}, drafts ${r.drafts}`);
    if (rows[0]) console.log(`\n--- ${subject}\n${body(rows.find((r) => r.drafts) ?? rows[0])}`);
  }
  if (dry === 'self') {
    // Mail test: one sample goes to the sending account itself and to nobody else.
    const self = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD } });
    await self.verify();
    const sample = rows[0] ?? { reviewer: '', email: process.env.GMAIL_USER, assigned: 5, submitted: 0, drafts: 0 };
    await self.sendMail({ from: `Yoonseok Heo <${process.env.GMAIL_USER}>`, to: process.env.GMAIL_USER, subject: `[TEST] ${subject}`, text: body(sample) });
    console.log('Mail test: one sample sent to the sending account only.');
    process.exit(0);
  }
  if (dry === 'self') {
    // Mail test: one sample goes to the sending account itself and to nobody else.
    const self = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD } });
    await self.verify();
    const sample = rows[0] ?? { reviewer: '', email: process.env.GMAIL_USER, assigned: 5, submitted: 0, drafts: 0 };
    await self.sendMail({ from: `Yoonseok Heo <${process.env.GMAIL_USER}>`, to: process.env.GMAIL_USER, subject: `[TEST] ${subject}`, text: body(sample) });
    console.log('Mail test: one sample sent to the sending account only.');
    process.exit(0);
  }
  if (dry === 'self') {
    // Mail test: one sample goes to the sending account itself and to nobody else.
    const self = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD } });
    await self.verify();
    const sample = rows[0] ?? { reviewer: '', email: process.env.GMAIL_USER, assigned: 5, submitted: 0, drafts: 0 };
    await self.sendMail({ from: `Yoonseok Heo <${process.env.GMAIL_USER}>`, to: process.env.GMAIL_USER, subject: `[TEST] ${subject}`, text: body(sample) });
    console.log('Mail test: one sample sent to the sending account only.');
    process.exit(0);
  }
  console.log('Dry run: nothing sent.');
  process.exit(0);
}

const mail = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD } });
await mail.verify();
const sent = [], failed = [];
for (const r of rows) {
  try { await mail.sendMail({ from: `Yoonseok Heo <${process.env.GMAIL_USER}>`, to: r.email, subject, text: body(r) }); sent.push(r); }
  catch { failed.push(r); }
  await new Promise((done) => setTimeout(done, 1500));
}
const line = (r) => `${names[r.reviewer] ?? r.reviewer} <${r.email}> ${r.submitted}/${r.assigned}, drafts ${r.drafts}`;
await mail.sendMail({ from: process.env.GMAIL_USER, to: process.env.GMAIL_USER, subject: `[${course.course}] Reminder sent to ${sent.length} students${failed.length ? `, ${failed.length} FAILED` : ''}`,
  text: `Sent (${sent.length}):\n${sent.map(line).join('\n')}\n\nFailed (${failed.length}):\n${failed.map(line).join('\n')}\n` });
console.log(`Sent ${sent.length}, failed ${failed.length}. A summary went to the instructor.`);
process.exit(failed.length ? 1 : 0);
