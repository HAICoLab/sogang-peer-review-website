// Shared peer review page. Each course folder supplies a config and calls boot().
import { createApi } from './api.js';
import { dict, errorText, formatKst, getLang, setLang } from './i18n.js';
import { renderAdmin } from './admin.js';

export const state = { config: null, api: null, lang: 'ko', t: null, email: null, data: null };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const main = () => document.getElementById('main');
let leave = null; // called before the current view is replaced; returns false to stay on it
let shown = location.hash; // the page on screen, to return to when leaving is cancelled
let rerender = false; // set when the same page is drawn again (language switch)

export async function boot(config) {
  state.config = config;
  state.lang = getLang();
  state.t = dict(state.lang);
  document.documentElement.lang = state.lang;
  state.api = await createApi(config);
  window.addEventListener('hashchange', route);
  await refresh();
}

// Reloads everything this account may see, then redraws the current page.
export async function refresh() {
  state.email = await state.api.user();
  state.data = null;
  if (state.email) {
    try { state.data = await state.api.read(); }
    catch (e) {
      if (String(e.message).includes('pr:auth')) { await state.api.signOut(); state.email = null; }
      else { main().innerHTML = `<p class="notice warn">${esc(errorText(state.t, e))}</p>`; return; }
    }
  }
  route();
}

function header() {
  const { t, lang, data, config } = state;
  const links = [];
  if (data && !data.enrollment_required) {
    if (data.role !== 'admin' || data.assignments.length) links.push(`<a href="#/">${esc(t.myReviews)}</a>`, `<a href="#/team">${esc(t.myTeam)}</a>`);
    if (data.finals) links.push(`<a href="#/finals">${esc(t.finals)}</a>`);
    if (data.member_eval) links.push(`<a href="#/members">${esc(t.memberEval)}</a>`);
    if (data.role === 'admin') links.push(`<a href="#/admin">${esc(t.admin)}</a>`);
  }
  links.push(`<button class="link nav-btn" data-lang>${lang === 'ko' ? 'English' : '한국어'}</button>`);
  if (state.email) links.push(`<button class="link nav-btn" data-logout>${esc(t.logout)}</button>`);
  const el = document.getElementById('header');
  el.innerHTML = `<a href="#/" class="brand"><span class="brand-course">${esc(config.title[lang])}</span><span class="brand-site">${esc(t.site)}</span></a><nav>${links.join('')}</nav>`;
  el.querySelector('[data-lang]').onclick = () => {
    state.lang = lang === 'ko' ? 'en' : 'ko';
    setLang(state.lang);
    state.t = dict(state.lang);
    document.documentElement.lang = state.lang;
    rerender = true;
    route();
  };
  demoBar();
  const out = el.querySelector('[data-logout]');
  if (out) out.onclick = async () => {
    if (leave) { const kept = leave(false); if (kept === false) return; await kept; leave = null; } // finish saving before the session ends
    await state.api.signOut(); location.hash = '#/'; await refresh();
  };
}

// Practice mode: a bar that says so, switches between the two stages and starts over.
function demoBar() {
  const { t, api } = state;
  if (!api.demo) return;
  let bar = document.getElementById('demo-bar');
  if (!bar) { bar = document.createElement('div'); bar.id = 'demo-bar'; bar.className = 'wrap'; main().before(bar); }
  const released = api.demoStage();
  bar.innerHTML = `<p class="notice warn demo-bar"><strong>${esc(t.demoTitle)}</strong> ${esc(t.demoNote)}
    <span class="demo-actions"><button class="link" data-stage>${esc(released ? t.demoToReview : t.demoToRebuttal)}</button>
    <button class="link" data-reset>${esc(t.demoReset)}</button></span></p>`;
  bar.querySelector('[data-stage]').onclick = async () => { api.demoSetStage(!released); location.hash = released ? '#/' : '#/team'; await refresh(); };
  bar.querySelector('[data-reset]').onclick = async () => { leave = null; api.demoReset(); location.hash = '#/'; await refresh(); };
}

// A tab left open keeps running the code it loaded. Each release publishes a new version.txt;
// when it differs from the one this tab first saw, the tab reloads itself. It never does so
// while a review form is open (leave is set then), and asks at most once a minute.
let version = null, versionAsked = 0;
async function reloadIfOutdated() {
  if (leave || Date.now() - versionAsked < 60_000) return;
  versionAsked = Date.now();
  try {
    const res = await fetch(new URL(`./version.txt?${Date.now()}`, import.meta.url), { cache: 'no-store' });
    if (!res.ok) return;
    const now = (await res.text()).trim();
    if (version === null) version = now;
    else if (now && now !== version && !leave) location.reload();
  } catch { /* offline or no version file: keep going */ }
}

document.addEventListener('visibilitychange', () => { if (!document.hidden) reloadIfOutdated(); });

function route() {
  const staying = rerender;
  rerender = false;
  if (leave) {
    if (leave(staying) === false) { history.replaceState(null, '', shown || '#/'); return; }
    leave = null;
  }
  shown = location.hash;
  reloadIfOutdated();
  header();
  const { t, data } = state;
  const el = main();
  if (!state.email) return loginView(el);
  if (state.api.recovery()) return newPasswordView(el);
  if (!data) return;
  if (data.enrollment_required) {
    el.innerHTML = `<div class="card narrow"><h1>${esc(t.enrollTitle)}</h1><p class="sub">${esc(t.enrollBody(state.email, state.config.courseCode))}</p>
      <div class="actions"><button class="btn" type="button" id="other-account">${esc(t.enrollOther)}</button>
      <a class="link" href="${esc(state.config.teamBuildingUrl)}">${esc(t.enrollLink)}</a></div></div>`;
    el.querySelector('#other-account').onclick = async () => { await state.api.signOut(); location.hash = '#/'; await refresh(); };
    return;
  }
  const path = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (path.length === 0 && data.role === 'admin' && data.assignments.length === 0) path.push('admin');
  window.scrollTo(0, 0);
  if (path.length === 0) return dashboardView(el);
  if (path[0] === 'review' && path[1]) return reviewView(el, path[1]);
  if (path[0] === 'team') return teamView(el);
  if (path[0] === 'members') return memberEvalView(el);
  if (path[0] === 'finals') return path[1] ? finalTeamView(el, Number(path[1])) : finalsView(el);
  if (path[0] === 'admin' && data.role === 'admin') return renderAdmin(el, path.slice(1));
  el.innerHTML = `<p class="card">${esc(t.notFound)}</p>`;
}
export const redraw = route;

async function loginView(el, mode = 'signin') {
  const { t, api } = state;
  // The local test server signs in by picking an account; the real site asks for a password.
  const users = api.dev ? await api.devUsers() : null;
  if (mode === 'forgot') {
    el.innerHTML = `<form class="card narrow" id="forgot">
      <h1>${esc(t.forgotTitle)}</h1><p class="sub">${esc(t.forgotBody)}</p>
      <div class="field"><label for="email">${esc(t.email)}</label><input id="email" name="email" type="email" autocomplete="username" required></div>
      <div class="actions"><button class="btn" type="submit">${esc(t.forgotSend)}</button><span class="state" role="status"></span></div>
      <p class="small"><button type="button" class="link" data-back>${esc(t.backToSignIn)}</button></p></form>`;
    el.querySelector('[data-back]').onclick = () => loginView(el);
    el.querySelector('#forgot').onsubmit = async (e) => {
      e.preventDefault();
      const note = el.querySelector('.state'), btn = el.querySelector('button[type=submit]');
      btn.disabled = true;
      try {
        await api.resetPassword(new FormData(e.target).get('email'));
        el.querySelector('#forgot').innerHTML = `<h1>${esc(t.forgotTitle)}</h1><p class="notice">${esc(t.forgotSent)}</p>
          <p class="small"><button type="button" class="link" data-back>${esc(t.backToSignIn)}</button></p>`;
        el.querySelector('[data-back]').onclick = () => loginView(el);
      } catch (err) { btn.disabled = false; note.className = 'state err'; note.textContent = String(err.message).includes('pr:wait') ? t.forgotWait : t.errSignInLater; }
    };
    return;
  }
  el.innerHTML = `<form class="card narrow" id="login">
    <h1>${esc(t.signInTitle)}</h1><p class="sub">${esc(users ? '시험용 화면입니다. 계정을 골라 비밀번호 없이 들어갑니다. 실제 사이트에는 이 목록이 없습니다.' : t.signInBody)}</p>
    ${api.linkExpired ? `<p class="notice warn">${esc(t.linkExpired)}</p>` : ''}
    <div class="field"><label for="email">${esc(t.email)}</label>${users
      ? `<select id="email" name="email">${users.map((u) => `<option value="${esc(u.email)}">${esc(u.label)}</option>`).join('')}</select>`
      : '<input id="email" name="email" type="email" autocomplete="username" required>'}</div>
    ${users ? '' : `<div class="field"><label for="password">${esc(t.password)}</label><input id="password" name="password" type="password" autocomplete="current-password" required></div>`}
    <div class="actions"><button class="btn" type="submit">${esc(t.signIn)}</button><span class="state err" role="status"></span></div>
    ${state.config.passwordReset === false ? '' : `<p class="small"><button type="button" class="link" data-forgot>${esc(t.forgot)}</button></p>`}</form>`;
  const forgot = el.querySelector('[data-forgot]');
  if (forgot) forgot.onclick = () => loginView(el, 'forgot');
  el.querySelector('#login').onsubmit = async (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    try { await api.signIn(form.get('email'), form.get('password')); await refresh(); }
    catch (err) { el.querySelector('.state').textContent = String(err.message).includes('pr:signin') ? t.errSignIn : t.errSignInLater; }
  };
}

// Shown after a password reset link: nothing else opens until a new password is set.
function newPasswordView(el) {
  const { t, api } = state;
  el.innerHTML = `<form class="card narrow" id="newpw">
    <h1>${esc(t.newPwTitle)}</h1><p class="sub">${esc(t.newPwBody)}</p>
    <div class="field"><label for="pw1">${esc(t.newPw)}</label><input id="pw1" name="pw1" type="password" autocomplete="new-password" minlength="8" required></div>
    <div class="field"><label for="pw2">${esc(t.newPwAgain)}</label><input id="pw2" name="pw2" type="password" autocomplete="new-password" minlength="8" required></div>
    <div class="actions"><button class="btn" type="submit">${esc(t.newPwSave)}</button><span class="state err" role="status"></span></div></form>`;
  el.querySelector('#newpw').onsubmit = async (e) => {
    e.preventDefault();
    const form = new FormData(e.target), note = el.querySelector('.state');
    if (form.get('pw1') !== form.get('pw2')) { note.textContent = t.newPwMismatch; return; }
    try { await api.setPassword(form.get('pw1')); location.hash = '#/'; await refresh(); }
    catch (err) {
      const m = String(err.message);
      note.textContent = m.includes('pr:same_password') ? t.newPwSame : m.includes('pr:weak_password') ? t.newPwWeak : t.errSignInLater;
    }
  };
}

// A reminder shown on the other pages while the teammate evaluation is open and not yet submitted.
function memberTodoHtml() {
  const { t, data } = state, ev = data.member_eval;
  if (!ev || ev.closed || ev.members.every((m) => m.score !== null)) return '';
  return `<p class="notice warn">${esc(t.memberTodo)} <a href="#/members">${esc(t.memberGo)} →</a></p>`;
}

// The criteria of the finalist review: the course lists them, the server says how many.
export const finalCriteria = () => (state.config.finalCriteria ?? state.config.criteria).slice(0, state.data.settings.final_criteria);
const finalState = (x) => (x.own ? 'own' : x.scores ? 'submitted' : x.locked ? 'locked' : 'none');

function finalsTodoHtml() {
  const { t, data } = state, fin = data.finals;
  if (!fin || fin.closed || !fin.teams.some((x) => finalState(x) === 'none')) return '';
  return `<p class="notice warn">${esc(t.finalsTodo)} <a href="#/finals">${esc(t.finalsGo)} →</a></p>`;
}

function dashboardView(el) {
  const { t, lang, data } = state;
  const rows = data.assignments;
  const done = rows.filter((r) => r.status === 'submitted').length;
  const closed = data.settings.review_closed;
  if (!data.settings.open) { el.innerHTML = `<h1>${esc(t.myReviews)}</h1>${finalsTodoHtml()}${memberTodoHtml()}<p class="card">${esc(t.notOpen)}</p>`; return; }
  el.innerHTML = `<h1>${esc(t.myReviews)}</h1>${finalsTodoHtml()}${memberTodoHtml()}
    <div class="meta"><div><b>${esc(t.progress(done, rows.length))}</b></div>
      <div>${esc(t.deadline)}<b>${esc(formatKst(data.settings.review_deadline, lang) ?? t.noDeadline)}</b></div></div>
    <p class="notice ${closed ? 'warn' : ''}">${esc(closed ? t.deadlinePassed : t.anonymous)}</p>
    ${rows.length ? '' : `<p class="card">${esc(t.noAssignments)}</p>`}
    <ul class="list">${rows.map((r) => `<li class="item">
      <span class="item-no">${esc(t.team(r.team_no))}</span><span class="item-title">${esc(r.title)}</span>
      ${r.locked && r.status === 'none' ? `<span class="badge">${esc(t.teamLocked)}</span>` : `<span class="badge ${r.status}">${esc(t.status[r.status])}</span>
      <a class="btn ${r.status === 'submitted' ? 'ghost' : ''}" href="#/review/${esc(r.id)}">${esc(r.status === 'none' ? t.write : r.status === 'draft' ? t.continue : t.view)}</a>`}
    </li>`).join('')}</ul>`;
}

const youtubeId = (url) => url?.match(/(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/|\/live\/)([\w-]{11})/)?.[1] ?? null;
const driveId = (url) => url?.match(/drive\.google\.com\/(?:file\/d\/|open\?id=)([\w-]{20,})/)?.[1] ?? null;
const safeUrl = (url) => (url && /^https?:\/\//i.test(url) ? url : null);

// The video column may hold several links separated by spaces, for a video split into parts.
const videoUrls = (value) => (value ?? '').split(/\s+/).filter((u) => safeUrl(u));

function embedSrc(url) {
  const yt = youtubeId(url);
  if (yt) return `https://www.youtube-nocookie.com/embed/${yt}`;
  const drive = driveId(url);
  return drive ? `https://drive.google.com/file/d/${drive}/preview` : null;
}

const partHeading = (label, count) => (count > 1 ? `<p class="small"><strong>${esc(label)}</strong></p>` : '');

export function materialsHtml(team) {
  const { t } = state;
  const videos = videoUrls(team.youtube_url);
  const videoLabel = (i) => (videos.length > 1 ? `${t.video} ${i + 1}` : t.video);
  const players = videos.map((u, i) => [embedSrc(u), videoLabel(i)]).filter(([src]) => src)
    .map(([src, label]) => `${partHeading(label, videos.length)}<div class="video"><iframe src="${esc(src)}" title="${esc(label)}" allow="autoplay; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`);
  const links = [...videos.map((u, i) => [u, videoLabel(i)]), [team.report_url, t.report], [team.slides_url, t.slides], [team.code_url, t.code]]
    .filter(([u]) => safeUrl(u))
    .map(([u, label]) => `<a class="btn ghost" href="${esc(u)}" target="_blank" rel="noreferrer">${esc(label)} ↗</a>`);
  return `<div class="card"><h2>${esc(t.materials)}</h2>
    ${players.join('')}
    ${links.length ? `<div class="links">${links.join('')}</div>` : `<p class="small">${esc(t.notReady)}</p>`}</div>`;
}

function reviewView(el, id) {
  const { t, lang, data, config, api } = state;
  const a = data.assignments.find((x) => x.id === id);
  if (!a) { el.innerHTML = `<p class="card">${esc(t.notFound)}</p>`; return; }
  const s = data.settings;
  // A team that has not presented yet can be read but not written to.
  const closed = s.review_closed || a.locked;
  const pad = (items) => [...items, ...Array(Math.max(0, s.min_items - items.length)).fill('')];
  const kept = a.kept; // what was on screen when this page was last redrawn in place
  delete a.kept;
  const form = kept?.form ?? {
    scores: Array.from({ length: s.criteria }, (_, i) => a.scores[i] ?? null),
    strengths: pad(a.strengths), weaknesses: pad(a.weaknesses),
  };
  let status = a.status, dirty = false, rev = 0, timer = null, queue = Promise.resolve(), note = { kind: '', msg: '' };

  const section = (key, label, hint) => `<div class="field" role="group" aria-labelledby="${key}-label">
    <label id="${key}-label" for="${key}-0">${esc(label)}<span class="rule">${esc(t.itemsRule(s.min_items, s.item_max))}</span></label>
    <p class="hint">${esc(hint)}</p>
    ${form[key].map((item, i) => `<div class="point"><span class="point-no">${i + 1}</span><div>
      <textarea id="${key}-${i}" data-key="${key}" data-i="${i}" maxlength="${s.item_max}" aria-label="${esc(label)} ${i + 1}" ${closed ? 'disabled' : ''}>${esc(item)}</textarea>
      <div class="point-foot"><span class="short" data-short></span><span>
        ${!closed && form[key].length > s.min_items ? `<button type="button" class="link" data-remove="${key}" data-i="${i}">${esc(t.removePoint)}</button> ` : ''}
        <span data-count></span></span></div></div></div>`).join('')}
    ${!closed && form[key].length < s.max_items ? `<button type="button" class="link add" data-add="${key}">${esc(t.addPoint)}</button>` : ''}</div>`;

  const draw = () => {
    el.innerHTML = `<p><a href="#/">${esc(t.back)}</a></p><p class="tag">${esc(t.team(a.team_no))}</p><h1 class="page-title">${esc(a.title)}</h1>
      ${closed ? `<p class="notice warn">${esc(t.deadlinePassed)}</p>` : ''}
      <div class="split"><div class="left">${materialsHtml(a)}</div>
      <form class="card" id="review"><h2>${esc(t.scores)}</h2>
        ${config.criteria.slice(0, s.criteria).map((c, i) => `<div class="crit" role="radiogroup" aria-labelledby="crit-${i}">
          <div class="crit-name" id="crit-${i}">${i + 1}. ${esc(c[lang].name)}</div><p class="crit-q">${esc(c[lang].q)}</p>
          <div class="scale">${config.scale[lang].map((label, j) => `<label>
            <input type="radio" name="s${i}" value="${j + 1}" ${form.scores[i] === j + 1 ? 'checked' : ''} ${closed ? 'disabled' : ''}><b>${j + 1}</b>${esc(label)}</label>`).join('')}</div></div>`).join('')}
        ${section('strengths', t.strengths, t.strengthsHint)}${section('weaknesses', t.weaknesses, t.weaknessesHint)}
        <p class="small note">${esc(t.invalidNote)}</p>
        ${closed ? '' : `<div class="actions"><button class="btn" type="submit">${esc(status === 'submitted' ? t.resubmit : t.submit)}</button><span class="state ${note.kind}" role="status">${esc(note.msg)}</span></div>`}
      </form></div>`;
    el.querySelectorAll('textarea[data-key]').forEach(count);
    const f = el.querySelector('#review');
    f.onsubmit = (e) => { e.preventDefault(); save(true); };
    f.onchange = (e) => { if (e.target.type === 'radio') { form.scores[Number(e.target.name.slice(1))] = Number(e.target.value); changed(); } };
    f.oninput = (e) => { const d = e.target.dataset; if (d.key) { form[d.key][Number(d.i)] = e.target.value; count(e.target); changed(); } };
    f.onclick = (e) => {
      const d = e.target.dataset;
      if (d.add) form[d.add].push('');
      else if (d.remove) { form[d.remove].splice(Number(d.i), 1); changed(); }
      else return;
      draw();
    };
  };
  const count = (ta) => {
    const foot = ta.parentElement.querySelector('.point-foot');
    const n = ta.value.trim().length;
    foot.querySelector('[data-count]').textContent = `${ta.value.length} / ${s.item_max}`;
    foot.querySelector('[data-short]').textContent = n > 0 && n < s.item_min ? t.tooShort(s.item_min) : '';
  };
  const say = (kind, msg) => { note = { kind, msg }; const n = el.querySelector('.actions .state'); if (n) { n.className = `state ${kind}`; n.textContent = msg; } };
  const changed = () => {
    dirty = true;
    rev++;
    clearTimeout(timer);
    // Drafts save themselves shortly after typing stops. Submitted reviews change only on resubmit.
    if (status === 'submitted') say('', t.unsaved);
    else timer = setTimeout(() => save(false), 1200);
  };
  // Saves run one at a time, so an autosave still on its way cannot land after a submit.
  const save = (submit) => (queue = queue.then(() => send(submit)));
  const send = async (submit) => {
    clearTimeout(timer);
    if (!submit && status === 'submitted') return;
    const sent = rev, body = { scores: [...form.scores], strengths: [...form.strengths], weaknesses: [...form.weaknesses] };
    if (!submit) say('', t.saving);
    const btn = el.querySelector('button[type=submit]');
    if (submit && btn) btn.disabled = true;
    try {
      const res = await api.action('save_review', { assignment_id: a.id, submit, ...body });
      if (rev === sent) dirty = false; // typing during the request stays unsaved
      status = res.status;
      Object.assign(a, { status, scores: body.scores, strengths: body.strengths.filter((x) => x.trim()), weaknesses: body.weaknesses.filter((x) => x.trim()) });
      if (submit) { note = dirty ? { kind: '', msg: t.unsaved } : { kind: 'ok', msg: t.submitted }; if (location.hash === `#/review/${a.id}`) draw(); }
      else if (!dirty) say('', t.saved);
      // A draft saved while leaving the page: show its new status on the list.
      if (['', '#/'].includes(location.hash)) route();
    } catch (e) {
      say('err', errorText(t, e, s));
      if (btn) btn.disabled = false;
      // A lost connection is retried; a refusal by the rules (deadline, length) is not.
      if (!submit && dirty && !String(e.message).includes('pr:')) timer = setTimeout(() => save(false), 5000);
    }
  };
  const warn = (e) => { if (dirty) e.preventDefault(); };
  window.addEventListener('beforeunload', warn);
  leave = (staying) => {
    clearTimeout(timer);
    if (staying) { a.kept = { form, dirty }; window.removeEventListener('beforeunload', warn); return; }
    if (dirty && status === 'submitted' && !closed && !confirm(t.leaveUnsubmitted)) return false;
    window.removeEventListener('beforeunload', warn);
    if (dirty && status !== 'submitted' && !closed) return save(false); // keep the draft when moving to another page
  };
  draw();
  if (kept?.dirty) changed();
  draw();
}

export function reviewCardHtml(r, extra = '', footer = '') {
  const { t, lang, config } = state;
  const points = (items) => `<ol class="points">${items.filter((x) => x.trim()).map((x) => `<li>${esc(x)}</li>`).join('')}</ol>`;
  return `<article class="card"><div class="review-head"><span class="who">${esc(t.reviewer(r.reviewer_no))} ${extra}</span><span class="tag">OFFICIAL REVIEW</span></div>
    <div class="chips">${config.criteria.slice(0, state.data.settings.criteria).map((c, i) => `<span class="chip">${esc(c[lang].name)}<b>${esc(r.scores[i] ?? '–')}</b></span>`).join('')}</div>
    <p class="body-label">${esc(t.strengths)}</p>${points(r.strengths)}
    <p class="body-label">${esc(t.weaknesses)}</p>${points(r.weaknesses)}${footer}</article>`;
}

function teamView(el) {
  const { t, lang, data, api } = state;
  if (data.team_no === null) { el.innerHTML = `<h1>${esc(t.myTeam)}</h1><p class="card">${esc(t.noTeam)}</p>`; return; }
  const mine = data.my_team, people = (mine?.members ?? []).filter(Boolean);
  const membersHtml = !mine ? '' : `<p class="small">${esc(people.length === mine.members.length && people.length ? t.teamMembers(people.join(', ')) : t.teamSize(mine.members?.length ?? 0))}</p>`;
  if (!data.team) {
    el.innerHTML = `<h1>${esc(t.myTeam)}</h1>${memberTodoHtml()}${mine ? `<div class="card"><p class="tag">${esc(t.team(mine.team_no))}</p><h2>${esc(mine.title)}</h2>${membersHtml}<p class="small">${esc(t.teamWrong)}</p></div>` : ''}
      <p class="card">${esc(t.locked)}</p>`;
    return;
  }
  const team = data.team, s = data.settings, closed = s.rebuttal_closed;
  el.innerHTML = `<p class="tag">${esc(t.team(team.team_no))}</p><h1>${esc(team.title)}</h1>${membersHtml}${memberTodoHtml()}<p class="sub">${esc(t.received(team.reviews.length))}</p>
    ${team.reviews.map((r) => reviewCardHtml(r)).join('')}
    <form class="card" id="rebuttal"><h2>${esc(t.rebuttal)}</h2><p class="small">${esc(t.rebuttalGuide)}</p>
      ${s.rebuttal_deadline ? `<p class="small">${esc(t.rebuttalDeadline)}: <b>${esc(formatKst(s.rebuttal_deadline, lang))}</b></p>` : ''}
      ${closed ? `<p class="notice warn">${esc(t.rebuttalClosed)}</p>` : ''}
      ${[1, 2, 3].map((pos) => {
        const b = team.rebuttals.find((x) => x.pos === pos) ?? {};
        return `<div class="field"><label for="body_${pos}">${esc(t.rebuttalN(pos))}</label>
          <div class="select-wrap"><select name="reviewer_${pos}" aria-label="${esc(t.toReviewer)}" ${closed ? 'disabled' : ''}>
            <option value="">${esc(t.toReviewer)}: ${esc(t.choose)}</option>
            ${team.reviews.map((r) => `<option value="${r.reviewer_no}" ${b.reviewer_no === r.reviewer_no ? 'selected' : ''}>${esc(t.reviewer(r.reviewer_no))}</option>`).join('')}</select></div>
          <textarea id="body_${pos}" name="body_${pos}" maxlength="5000" ${closed ? 'disabled' : ''}>${esc(b.body ?? '')}</textarea></div>`;
      }).join('')}
      ${closed ? '' : `<div class="actions"><button class="btn" type="submit">${esc(t.saveRebuttal)}</button><span class="state" role="status"></span></div>`}</form>`;
  el.querySelector('#rebuttal').onsubmit = async (e) => {
    e.preventDefault();
    const form = new FormData(e.target), note = el.querySelector('#rebuttal .state');
    const items = [1, 2, 3].map((pos) => ({ pos, reviewer_no: Number(form.get(`reviewer_${pos}`)) || null, body: form.get(`body_${pos}`) }));
    try {
      await api.action('save_rebuttal', { items });
      team.rebuttals = items;
      note.className = 'state ok'; note.textContent = t.rebuttalSaved;
    } catch (err) { note.className = 'state err'; note.textContent = errorText(t, err, s); }
  };
}

// Teammate evaluation: one score from 1 to 5 for each member of the team, the student
// included, and an optional comment. The server returns only what this student gave.
function memberEvalView(el) {
  const { t, lang, data, api } = state;
  const ev = data.member_eval;
  if (!ev) { el.innerHTML = `<h1>${esc(t.memberEval)}</h1><p class="card">${esc(t.memberNone)}</p>`; return; }
  const closed = ev.closed;
  // What is on screen is kept on the data, so a language switch redraws it as typed.
  ev.form ??= ev.members.map((m) => ({ key: m.key, score: m.score, comment: m.comment ?? '' }));
  const form = ev.form;
  let note = ev.note ?? { kind: '', msg: '' };
  delete ev.note;
  const submitted = () => ev.members.every((m) => m.score !== null);
  const label = (m, i) => `${m.name || t.memberUnnamed(i + 1)}${m.self ? ` (${t.memberSelf})` : ''}`;
  el.innerHTML = `<h1>${esc(t.memberEval)}</h1><p class="sub">${esc(t.memberIntro)}</p>
    <p class="notice">${esc(t.memberPrivate)}</p>
    ${ev.deadline ? `<div class="meta"><div>${esc(t.memberDeadline)}<b>${esc(formatKst(ev.deadline, lang))}</b></div></div>` : ''}
    ${closed ? `<p class="notice warn">${esc(t.memberClosed)}</p>` : ''}
    <form class="card" id="members">
      ${ev.members.map((m, i) => `<div class="crit" role="radiogroup" aria-labelledby="mem-${i}">
        <div class="crit-name" id="mem-${i}">${esc(label(m, i))}</div>
        <div class="scale">${t.memberScale.map((text, j) => `<label>
          <input type="radio" name="m${i}" value="${j + 1}" ${form[i].score === j + 1 ? 'checked' : ''} ${closed ? 'disabled' : ''}><b>${j + 1}</b>${esc(text)}</label>`).join('')}</div>
        <div class="field"><label for="mc-${i}">${esc(t.memberComment)}</label><p class="hint">${esc(t.memberCommentHint)}</p>
          <textarea id="mc-${i}" data-i="${i}" maxlength="1000" ${closed ? 'disabled' : ''}>${esc(form[i].comment)}</textarea></div></div>`).join('')}
      ${closed ? '' : `<div class="actions"><button class="btn" type="submit">${esc(submitted() ? t.memberResave : t.memberSave)}</button><span class="state ${note.kind}" role="status">${esc(note.msg)}</span></div>`}
    </form>`;
  const f = el.querySelector('#members');
  const dirty = () => form.some((x, i) => x.score !== ev.members[i].score || x.comment !== (ev.members[i].comment ?? ''));
  f.onchange = (e) => { if (e.target.type === 'radio') form[Number(e.target.name.slice(1))].score = Number(e.target.value); };
  f.oninput = (e) => { if (e.target.dataset.i) form[Number(e.target.dataset.i)].comment = e.target.value; };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const state_ = f.querySelector('.state'), btn = f.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      await api.action('save_member_eval', { items: form.map((x) => ({ key: x.key, score: x.score, comment: x.comment })) });
      ev.members.forEach((m, i) => { m.score = form[i].score; m.comment = form[i].comment.trim(); form[i].comment = m.comment; });
      ev.note = { kind: 'ok', msg: t.memberSaved };
      rerender = true; // same page, drawn again with the saved state
      route();
    } catch (err) { state_.className = 'state err'; state_.textContent = errorText(t, err, data.settings); btn.disabled = false; }
  };
  const warn = (e) => { if (dirty()) e.preventDefault(); };
  window.addEventListener('beforeunload', warn);
  leave = (staying) => {
    if (!staying && !closed && dirty()) { if (!confirm(t.memberLeave)) return false; delete ev.form; }
    window.removeEventListener('beforeunload', warn);
  };
}

// Finalist review: every student scores each finalist, in presentation order, on the
// finalist criteria. There is nothing to write, and a student never scores their own team.
function finalsView(el) {
  const { t, lang, data } = state, fin = data.finals;
  if (!fin) { el.innerHTML = `<h1>${esc(t.finals)}</h1><p class="card">${esc(t.finalsNone)}</p>`; return; }
  const mine = fin.teams.filter((x) => !x.own), done = mine.filter((x) => x.scores).length;
  el.innerHTML = `<h1>${esc(t.finals)}</h1><p class="sub">${esc(t.finalsIntro)}</p>
    <div class="meta"><div><b>${esc(t.progress(done, mine.length))}</b></div>
      <div>${esc(t.deadline)}<b>${esc(formatKst(fin.deadline, lang) ?? t.noDeadline)}</b></div></div>
    <p class="notice ${fin.closed ? 'warn' : ''}">${esc(fin.closed ? t.finalsClosed : t.finalsPrivate)}</p>
    <ul class="list">${fin.teams.map((x) => { const st = finalState(x); return `<li class="item">
      <span class="item-no">${esc(t.finalsOrder(x.seq))} · ${esc(t.team(x.team_no))}</span><span class="item-title">${esc(x.title)}</span>
      ${st === 'own' ? `<span class="badge">${esc(t.finalsOwn)}</span>`
        : st === 'locked' ? `<span class="badge">${esc(t.teamLocked)}</span>`
        : `<span class="badge ${st === 'submitted' ? 'submitted' : ''}">${esc(t.status[st])}</span>
      <a class="btn ${st === 'submitted' ? 'ghost' : ''}" href="#/finals/${x.team_no}">${esc(st === 'submitted' ? t.view : t.finalsScore)}</a>`}
    </li>`; }).join('')}</ul>`;
}

function finalTeamView(el, teamNo) {
  const { t, lang, data, config, api } = state, fin = data.finals;
  const x = fin?.teams.find((y) => y.team_no === teamNo);
  if (!x || x.own) { el.innerHTML = `<p><a href="#/finals">${esc(t.back)}</a></p><p class="card">${esc(x ? t.finalsOwnNote : t.notFound)}</p>`; return; }
  const crit = finalCriteria(), closed = fin.closed || x.locked;
  x.form ??= Array.from({ length: crit.length }, (_, i) => x.scores?.[i] ?? null);
  const form = x.form;
  const note = x.note ?? { kind: '', msg: '' };
  delete x.note;
  const next = fin.teams.find((y) => y.seq > x.seq && finalState(y) === 'none') ?? fin.teams.find((y) => y.team_no !== x.team_no && finalState(y) === 'none');
  const dirty = () => form.some((v, i) => v !== (x.scores?.[i] ?? null));
  el.innerHTML = `<p><a href="#/finals">${esc(t.back)}</a></p><p class="tag">${esc(t.finalsOrder(x.seq))} · ${esc(t.team(x.team_no))}</p><h1 class="page-title">${esc(x.title)}</h1>
    ${closed ? `<p class="notice warn">${esc(fin.closed ? t.finalsClosed : t.errors['pr:team_closed'])}</p>` : ''}
    <div class="split"><div class="left">${materialsHtml(x)}</div>
    <form class="card" id="final"><h2>${esc(t.scores)}</h2>
      ${crit.map((c, i) => `<div class="crit" role="radiogroup" aria-labelledby="fcrit-${i}">
        <div class="crit-name" id="fcrit-${i}">${i + 1}. ${esc(c[lang].name)}</div><p class="crit-q">${esc(c[lang].q)}</p>
        <div class="scale">${config.scale[lang].map((label, j) => `<label>
          <input type="radio" name="f${i}" value="${j + 1}" ${form[i] === j + 1 ? 'checked' : ''} ${closed ? 'disabled' : ''}><b>${j + 1}</b>${esc(label)}</label>`).join('')}</div></div>`).join('')}
      ${closed ? '' : `<div class="actions"><button class="btn" type="submit">${esc(x.scores ? t.resubmit : t.submit)}</button><span class="state ${note.kind}" role="status">${esc(note.msg)}</span>
        ${x.scores && !dirty() && next ? `<a class="btn ghost" href="#/finals/${next.team_no}">${esc(t.finalsNext)} →</a>` : ''}</div>`}
    </form></div>`;
  const f = el.querySelector('#final');
  f.onchange = (e) => { if (e.target.type === 'radio') form[Number(e.target.name.slice(1))] = Number(e.target.value); };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const out = f.querySelector('.state'), btn = f.querySelector('button[type=submit]');
    if (form.includes(null)) { out.className = 'state err'; out.textContent = t.errors['pr:scores']; return; }
    btn.disabled = true;
    try {
      await api.action('save_final', { team_no: x.team_no, scores: form });
      x.scores = [...form];
      x.note = { kind: 'ok', msg: t.finalsSaved };
      rerender = true;
      route();
    } catch (err) { out.className = 'state err'; out.textContent = errorText(t, err, data.settings); btn.disabled = false; }
  };
  const warn = (e) => { if (dirty()) e.preventDefault(); };
  window.addEventListener('beforeunload', warn);
  leave = (staying) => {
    if (!staying && !closed && dirty()) { if (!confirm(t.finalsLeave)) return false; }
    if (!staying) delete x.form;
    window.removeEventListener('beforeunload', warn);
  };
}
