// Instructor pages. Only an account with the admin role receives data.admin from the server.
import { esc, finalCriteria, materialsHtml, redraw, refresh, reviewCardHtml, state } from './app.js';
import { assign, stats } from './assign.js';
import { download, parseCsv, pick, toCsv } from './csv.js';
import { errorText, fromKstInput, toKstInput } from './i18n.js';
import { peerScore, reviewScore } from './scoring.js';

const fmt = (n, digits = 2) => (n === null || n === undefined || Number.isNaN(n) ? '–' : n.toFixed(digits));

// The database keeps a name only for students on a team, so teammates can see who is on
// their team. Everything shown here comes from the roster file the instructor loads, kept
// in this browser.
const namesKey = () => `pr-names-${state.config.prefix}`;
// Names come from the server for students on a team; names from a roster file loaded in this
// browser fill in the rest (students without a team).
const names = () => ({
  ...JSON.parse(localStorage.getItem(namesKey()) ?? '{}'),
  ...Object.fromEntries((state.data?.admin?.roster ?? []).filter((r) => r.name).map((r) => [r.student_number, r.name])),
});
const who = (sn) => (names()[sn] ? `${names()[sn]} (${sn})` : sn);

function teamRows() {
  const { admin } = state.data;
  return admin.teams.map((t) => {
    const mine = admin.reviews.filter((r) => r.team_no === t.team_no);
    const valid = mine.filter((r) => r.status === 'submitted' && !r.invalid);
    return {
      ...t, assigned: mine.length, submitted: mine.filter((r) => r.status === 'submitted').length, valid: valid.length,
      peer: peerScore(valid.map((r) => reviewScore(r.scores))),
      means: Array.from({ length: state.data.settings.criteria }, (_, i) => (valid.length ? valid.reduce((a, r) => a + r.scores[i], 0) / valid.length : null)),
      rebuttals: admin.rebuttals.filter((b) => b.team_no === t.team_no).length,
    };
  });
}

function studentRows() {
  const { admin } = state.data;
  return admin.roster.map((s) => {
    const mine = admin.reviews.filter((r) => r.reviewer === s.student_number);
    const graded = mine.filter((r) => r.diligence !== null);
    return {
      ...s, assigned: mine.length, submitted: mine.filter((r) => r.status === 'submitted').length,
      drafts: mine.filter((r) => r.status === 'draft').length, invalid: mine.filter((r) => r.invalid).length,
      diligence: graded.length ? graded.reduce((a, r) => a + r.diligence, 0) / graded.length : null,
    };
  });
}

// Teammate evaluation, per team of two or more. A member is marked for a look when
// teammates rated them low, or when their own rating is far above what teammates gave.
function memberTeams() {
  const { admin } = state.data;
  const evals = admin.member_evals ?? [];
  return admin.teams.filter((t) => t.members.length > 1).map((t) => {
    const inTeam = evals.filter((e) => t.members.includes(e.rater) && t.members.includes(e.ratee));
    const members = t.members.map((sn) => {
      const given = inTeam.filter((e) => e.rater === sn);
      const fromOthers = inTeam.filter((e) => e.ratee === sn && e.rater !== sn).map((e) => e.score);
      const self = inTeam.find((e) => e.rater === sn && e.ratee === sn)?.score ?? null;
      const mean = fromOthers.length ? fromOthers.reduce((a, b) => a + b, 0) / fromOthers.length : null;
      const flags = [];
      if (mean !== null && mean <= 3) flags.push('받은 평균 3점 이하');
      else if (fromOthers.some((v) => v <= 2)) flags.push('2점 이하를 받음');
      if (mean !== null && self !== null && self - mean >= 1.5) flags.push('자기 평가가 팀원 평가보다 1.5점 이상 높음');
      return { sn, submitted: given.length >= t.members.length, self, mean, flags };
    });
    return { ...t, evals: inTeam, people: members, flagged: members.some((m) => m.flags.length) };
  }).sort((a, b) => Number(b.flagged) - Number(a.flagged) || a.team_no - b.team_no);
}

function memberSectionHtml() {
  const teams = memberTeams();
  if (!teams.length) return '';
  const people = teams.flatMap((t) => t.people);
  const cell = (t, rater, ratee) => {
    const e = t.evals.find((x) => x.rater === rater && x.ratee === ratee);
    return `<td class="num"${rater === ratee ? ' style="color:var(--muted)"' : ''}>${e ? (e.score <= 2 && rater !== ratee ? `<b>${e.score}</b>` : e.score) : '–'}</td>`;
  };
  return `<section class="card" id="member-evals"><div class="review-head"><h2 style="margin:0">팀원 평가</h2><button class="link" data-export="members">팀원 평가 CSV</button></div>
    <p class="small">2인 이상 팀 ${teams.length}개 · 제출 ${people.filter((p) => p.submitted).length} / ${people.length}명 · 확인이 필요한 팀 ${teams.filter((t) => t.flagged).length}개. 이 내용은 이 화면에서만 보이고 학생에게는 어떤 형태로도 공개되지 않습니다.<br>
      표는 가로줄이 평가한 학생, 세로줄이 평가받은 학생입니다. 흐린 칸은 자기 평가입니다. "확인 필요"는 팀원에게 받은 평균이 3점 이하이거나, 2점 이하를 받았거나, 자기 평가가 팀원 평가보다 1.5점 이상 높은 경우입니다.</p>
    ${teams.map((t) => `<details ${t.flagged ? 'open' : ''}><summary><b>${t.team_no}팀</b> ${esc(t.title)} <span class="small">· 제출 ${t.people.filter((p) => p.submitted).length}/${t.people.length}</span>
        ${t.flagged ? '<span class="badge bad">확인 필요</span>' : ''}</summary>
      <div class="scroll"><table><thead><tr><th>평가한 학생 ↓ / 받은 학생 →</th>${t.people.map((p) => `<th class="num">${esc(names()[p.sn] ?? p.sn)}</th>`).join('')}<th>제출</th></tr></thead>
        <tbody>${t.people.map((r) => `<tr><td>${esc(who(r.sn))}</td>${t.people.map((c) => cell(t, r.sn, c.sn)).join('')}<td>${r.submitted ? '' : '<span class="badge bad">미제출</span>'}</td></tr>`).join('')}
          <tr><td><b>팀원에게 받은 평균</b> <span class="small">(자기 평가 제외)</span></td>${t.people.map((p) => `<td class="num"><b>${fmt(p.mean, 1)}</b></td>`).join('')}<td></td></tr></tbody></table></div>
      ${t.people.filter((p) => p.flags.length).map((p) => `<p class="small"><span class="badge bad">확인 필요</span> ${esc(who(p.sn))}: ${esc(p.flags.join(', '))}</p>`).join('')}
      ${t.evals.filter((e) => e.comment).map((e) => `<p class="body-label">${esc(who(e.rater))} → ${e.rater === e.ratee ? '본인' : esc(who(e.ratee))} · ${e.score}점</p><p class="body-text">${esc(e.comment)}</p>`).join('')}
    </details>`).join('')}</section>`;
}

// Saving redraws the page, which would wipe a status line set beforehand, so the
// confirmation is kept here and shown after the redraw.
let flash = null;
const savedAt = () => new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
function showFlash(el) {
  if (!flash) return;
  const note = el.querySelector(flash.selector);
  if (note) { note.className = 'state ok'; note.textContent = `✓ ${flash.text} (${savedAt()})`; }
  flash = null;
}

// Finalist review: one row per finalist in presentation order, with what the class gave.
function finalRows() {
  const { admin } = state.data, n = finalCriteria().length;
  const students = admin.roster.length;
  return (admin.final_teams ?? []).map((f) => {
    const team = admin.teams.find((x) => x.team_no === f.team_no) ?? { title: '', members: [] };
    const mine = (admin.final_reviews ?? []).filter((r) => r.team_no === f.team_no);
    const totals = mine.map((r) => reviewScore(r.scores));
    return {
      ...f, title: team.title, eligible: students - team.members.length, count: mine.length,
      mean: totals.length ? totals.reduce((a, b) => a + b, 0) / totals.length : null, peer: peerScore(totals),
      means: Array.from({ length: n }, (_, i) => (mine.length ? mine.reduce((a, r) => a + r.scores[i], 0) / mine.length : null)),
    };
  });
}

function finalSectionHtml() {
  const { admin, settings } = state.data, crit = finalCriteria(), rows = finalRows();
  const ranked = [...rows].filter((x) => x.mean !== null).sort((a, b) => b.mean - a.mean);
  const finalists = new Set(rows.map((x) => x.team_no));
  const todo = admin.roster.map((r) => {
    const need = rows.filter((x) => x.team_no !== r.team_no).length;
    const done = (admin.final_reviews ?? []).filter((x) => x.reviewer === r.student_number && finalists.has(x.team_no)).length;
    return { ...r, need, done };
  }).filter((r) => r.done < r.need);
  return `<section class="card" id="finals"><div class="review-head"><h2 style="margin:0">Finalist 리뷰</h2>
      <span><button class="link" data-export="finals">Finalist 점수 CSV</button></span></div>
    <p class="small">Finalist 팀을 발표 순서대로 지정하면 수강생 전원이 자기 팀을 뺀 모든 Finalist 팀에 점수를 줍니다. 항목은 ${crit.map((c) => esc(c.ko.name)).join(', ')} (${crit.length}개, 각 1~5점)이고 글로 쓰는 의견은 없습니다. 위 설정의 "Finalist 리뷰 시작"을 켜야 학생에게 보입니다.</p>
    <form class="row" id="finals-form"><div><label class="small" for="final-teams">Finalist 팀 번호 (발표 순서대로, 쉼표로 구분)</label>
        <input id="final-teams" type="text" name="teams" placeholder="예: 25, 6, 21, 31, 16" value="${esc(rows.map((x) => x.team_no).join(', '))}"></div>
      <div class="fit"><button class="btn ghost" type="submit">Finalist 저장</button></div></form>
    <p class="state" id="finals-state" role="status"></p>
    ${rows.length ? `<div class="scroll"><table><thead><tr><th>발표</th><th>팀</th><th>프로젝트</th><th class="num">제출</th><th class="num">평균</th><th class="num">순위</th>
        <th class="num">최고·최저 제외</th>${crit.map((c) => `<th class="num">${esc(c.ko.name)}</th>`).join('')}<th>점수 입력</th></tr></thead>
      <tbody>${rows.map((x) => `<tr><td>${x.seq}</td><td style="white-space:nowrap">${x.team_no}팀</td><td>${esc(x.title)}</td>
        <td class="num">${x.count}/${x.eligible}</td><td class="num"><b>${fmt(x.mean)}</b></td><td class="num">${x.mean === null ? '–' : ranked.indexOf(x) + 1}</td>
        <td class="num">${fmt(x.peer)}</td>${x.means.map((m) => `<td class="num">${fmt(m)}</td>`).join('')}
        <td style="white-space:nowrap">${x.open ? '열림' : '<b>닫힘</b>'} · <button class="link" data-final-open="${x.team_no}" data-next="${x.open ? '' : '1'}">${x.open ? '닫기' : '열기'}</button></td></tr>`).join('')}</tbody></table></div>
      <p class="small" id="final-open-state">평균 = 받은 점수의 항목 평균을 다시 평균한 값. 발표가 끝난 팀만 열어 두려면 팀별로 닫아 두었다가 여세요. <button class="link" data-final-open="all" data-next="1">모두 열기</button> · <button class="link" data-final-open="all" data-next="">모두 닫기</button> <span class="state" role="status"></span></p>
      <details><summary>아직 다 제출하지 않은 학생 ${todo.length}명 / ${admin.roster.length}명</summary>
        <p class="small">${todo.map((r) => `${esc(who(r.student_number))} ${r.done}/${r.need}`).join(' · ') || '없음'}</p></details>` : '<p class="small">아직 지정된 Finalist 팀이 없습니다.</p>'}
  </section>`;
}

export function renderAdmin(el, path) {
  if (path[0] === 'team' && path[1]) return teamDetail(el, Number(path[1]));
  overview(el);
}

function overview(el) {
  const { data, config, api, t } = state;
  const { admin, settings } = data;
  const teams = teamRows().sort((a, b) => (b.peer ?? -1) - (a.peer ?? -1));
  const students = studentRows();
  const total = admin.reviews.length, done = admin.reviews.filter((r) => r.status === 'submitted').length;
  const written = admin.reviews.some((r) => r.status !== 'none') || (admin.member_evals ?? []).length > 0;
  const withMaterials = admin.teams.filter((x) => x.youtube_url || x.report_url || x.slides_url || x.code_url).length;
  const crit = config.criteria.slice(0, settings.criteria);

  el.innerHTML = `<h1>관리자</h1><p class="sub">제출 ${done} / ${total} · 리뷰어가 누구인지는 이 화면에서만 보입니다.</p>

    <details class="card" id="setup" ${admin.teams.length ? '' : 'open'}>
      <summary>1. 팀과 리뷰 배정 ${admin.teams.length ? `<span class="small">· ${admin.teams.length}팀, 배정 ${total}건 저장됨</span>` : ''}</summary>
      <p class="small">명단 CSV를 고르면 이 브라우저에서 배정을 계산해 미리 보여줍니다. 저장을 누르기 전에는 아무것도 바뀌지 않습니다.<br>
        필요한 열: <code>팀 번호</code>, <code>학번</code>, <code>프로젝트 Title</code>, (선택) <code>이름</code>. 팀 번호가 빈 학생은 리뷰만 하는 추가 리뷰어입니다. 팀원끼리 먼저 모든 팀을 고르게 나눠 맡고, 추가 리뷰어의 리뷰는 그 위에 리뷰가 적은 팀부터 더해집니다. 과제를 내지 않은 팀은 팀 번호를 비워 두세요. 이름은 DB에 저장하지 않고 이 브라우저에만 둡니다.</p>
      <div class="row"><div><label class="small" for="roster-file">명단 CSV</label><input id="roster-file" type="file" accept=".csv,text/csv"></div>
        <div class="fit"><label class="small" for="per">1인당 리뷰 수</label><input id="per" type="number" min="1" max="20" value="${state.config.reviewsPerStudent ?? 5}" style="width:110px"></div></div>
      <div id="setup-preview"></div>
      <p class="state" id="setup-state" role="status"></p>
    </details>

    <details class="card" id="materials">
      <summary>2. 평가 자료 <span class="small">· ${withMaterials} / ${admin.teams.length}팀 등록됨</span></summary>
      <p class="small">열: <code>team_no</code>, <code>youtube_url</code>, <code>report_url</code>, <code>slides_url</code>, <code>code_url</code>(GitHub 저장소, 없으면 비워 둠). 파일에 있는 팀의 링크를 파일 내용으로 바꿉니다. 영상은 YouTube와 Google Drive 링크를 받고, 여러 개로 나뉜 영상은 <code>youtube_url</code> 칸에 공백으로 구분해 넣습니다.</p>
      <div class="row"><div><input id="materials-file" type="file" accept=".csv,text/csv" aria-label="평가 자료 CSV"></div></div>
      <p class="state" id="materials-state" role="status"></p>
    </details>

    <form class="card" id="settings"><h2>3. 일정과 공개</h2>
      <div class="row">
        <div><label class="small" for="rd">리뷰 마감 (한국 시간)</label><input id="rd" type="datetime-local" name="review_deadline" value="${toKstInput(settings.review_deadline)}"></div>
        <div><label class="small" for="bd">반박 마감 (한국 시간)</label><input id="bd" type="datetime-local" name="rebuttal_deadline" value="${toKstInput(settings.rebuttal_deadline)}"></div>
        <div><label class="check"><input type="checkbox" name="open" ${settings.open ? 'checked' : ''}> 리뷰 시작 (학생에게 배정 공개)</label>
          <label class="check"><input type="checkbox" name="released" ${settings.released ? 'checked' : ''}> 반박 시작 (각 팀에 받은 리뷰 공개)</label></div>
        <div class="fit"><button class="btn" type="submit">저장</button></div></div>
      <div class="row">
        <div><label class="small" for="md">팀원 평가 마감 (한국 시간)</label><input id="md" type="datetime-local" name="member_deadline" value="${toKstInput(settings.member_deadline)}"></div>
        <div><label class="check"><input type="checkbox" name="member_open" ${settings.member_open ? 'checked' : ''}> 팀원 평가 시작 (2인 이상 팀의 학생에게 "팀원 평가" 메뉴 표시)</label></div></div>
      <div class="row">
        <div><label class="small" for="fd">Finalist 리뷰 마감 (한국 시간)</label><input id="fd" type="datetime-local" name="final_deadline" value="${toKstInput(settings.final_deadline)}"></div>
        <div><label class="check"><input type="checkbox" name="final_open" ${settings.final_open ? 'checked' : ''}> Finalist 리뷰 시작 (수강생 전원에게 "Finalist 리뷰" 메뉴 표시)</label></div></div>
      <p class="small">무효 처리한 리뷰는 팀에 보이지 않고 점수 계산에서도 빠집니다. 공개 전에 무효 리뷰를 정리해 주세요. <span class="state" role="status"></span></p>
    </form>

    <section class="card"><div class="review-head"><h2 style="margin:0">팀별 동료 평가 점수</h2>
        <span><button class="link" data-export="teams">팀 점수 CSV</button> · <button class="link" data-export="reviews">리뷰 전체 CSV</button></span></div>
      <p class="small">동료 점수 = 유효 리뷰별 항목 평균에서 최고·최저 하나씩 제외한 평균. 점수순 정렬.</p>
      <div class="scroll"><table><thead><tr><th>순위</th><th>팀</th><th>프로젝트</th><th class="num">인원</th><th class="num">제출</th><th class="num">유효</th>
        <th class="num">동료 점수</th>${crit.map((c) => `<th class="num">${esc(c.ko.name)}</th>`).join('')}<th class="num">반박</th><th>리뷰 작성</th></tr></thead>
        <tbody>${teams.map((x, i) => `<tr><td>${x.peer === null ? '–' : i + 1}</td>
          <td style="white-space:nowrap"><a href="#/admin/team/${x.team_no}">${x.team_no}팀</a></td><td>${esc(x.title)}</td>
          <td class="num">${x.members.length}</td><td class="num">${x.submitted}/${x.assigned}</td><td class="num">${x.valid}</td>
          <td class="num"><b>${fmt(x.peer)}</b></td>${x.means.map((m) => `<td class="num">${fmt(m)}</td>`).join('')}<td class="num">${x.rebuttals}</td>
          <td style="white-space:nowrap">${x.open !== false ? '열림' : '<b>닫힘</b>'} · <button class="link" data-team-open="${x.team_no}" data-next="${x.open !== false ? '' : '1'}">${x.open !== false ? '닫기' : '열기'}</button></td></tr>`).join('')}</tbody></table></div>
      <p class="small" id="team-open-state">수업 발표가 있는 과목은 발표가 끝난 팀만 열어 두면, 학생은 열린 팀의 리뷰만 쓸 수 있습니다. 위 설정의 "리뷰 시작"이 켜져 있어야 합니다. <button class="link" data-team-open="all" data-next="1">모든 팀 열기</button> · <button class="link" data-team-open="all" data-next="">모든 팀 닫기</button> <span class="state" role="status"></span></p>
    </section>

    ${finalSectionHtml()}

    ${memberSectionHtml()}

    <section class="card"><div class="review-head"><h2 style="margin:0">학생별 리뷰 현황</h2><button class="link" data-export="students">학생 현황 CSV</button></div>
      <div class="scroll"><table><thead><tr><th>팀</th><th>학생</th><th>이메일</th><th>가입</th><th class="num">제출</th><th class="num">임시저장</th><th class="num">무효</th><th class="num">성실도 평균</th></tr></thead>
        <tbody>${students.map((s) => `<tr><td>${s.team_no ?? '–'}</td><td>${esc(who(s.student_number))}</td><td>${esc(s.email ?? '')}</td>
          <td>${s.registered ? '' : '<span class="badge bad">미가입</span>'}</td>
          <td class="num">${s.assigned ? `<span class="badge ${s.submitted === s.assigned ? 'submitted' : s.submitted ? 'draft' : ''}">${s.submitted}/${s.assigned}</span>` : '–'}</td>
          <td class="num">${s.drafts}</td><td class="num">${s.invalid || ''}</td><td class="num">${fmt(s.diligence)}</td></tr>`).join('')}</tbody></table></div>
    </section>`;

  // 1. setup: parse the roster, compute the assignment here, show it, save on request
  const preview = el.querySelector('#setup-preview');
  let plan = null;
  const compute = async () => {
    const file = el.querySelector('#roster-file').files[0];
    if (!file) return;
    const rows = parseCsv(await file.text());
    const known = new Set(admin.roster.map((r) => r.student_number));
    const teamMap = new Map(), reviewers = [], nameMap = {}, unknown = [];
    for (const r of rows) {
      const sn = pick(r, '학번', 'student_number'), teamNo = Number(pick(r, '팀 번호', 'team_no')) || null;
      if (!sn) continue;
      if (!known.has(sn)) { unknown.push(sn); continue; }
      const name = pick(r, '이름', 'name');
      if (name) nameMap[sn] = name;
      if (teamNo) {
        if (!teamMap.has(teamNo)) teamMap.set(teamNo, { team_no: teamNo, title: pick(r, '프로젝트 Title', 'title') || `Team ${teamNo}`, members: [] });
        teamMap.get(teamNo).members.push(sn);
      }
      reviewers.push({ studentNo: sn, teamId: teamNo });
    }
    const teamList = [...teamMap.values()].sort((a, b) => a.team_no - b.team_no);
    const per = Number(el.querySelector('#per').value) || 5;
    if (teamList.length <= per) { preview.innerHTML = '<p class="notice warn">팀 수가 1인당 리뷰 수보다 많아야 합니다.</p>'; return; }
    const { rows: assigned, result } = assign(reviewers, teamList.map((x) => x.team_no), per);
    const st = stats(result, reviewers);
    const missing = admin.roster.filter((r) => !reviewers.some((x) => x.studentNo === r.student_number)).map((r) => r.student_number);
    plan = { teams: teamList, assignments: assigned.map((x) => ({ reviewer: x.studentNo, team_no: x.teamId, reviewer_no: x.reviewerNo })), nameMap };
    const extras = reviewers.filter((r) => r.teamId == null).length;
    const histText = (load) => {
      const h = {};
      for (const l of load.values()) h[l] = (h[l] ?? 0) + 1;
      return Object.entries(h).map(([k, v]) => `${k}개 × ${v}팀`).join(', ');
    };
    preview.innerHTML = `<div class="pre">팀 ${teamList.length}개 · 리뷰어 ${reviewers.length}명${extras ? ` (팀 없는 추가 리뷰어 ${extras}명 포함)` : ''} · 리뷰 ${assigned.length}건${
  extras ? `\n팀원 리뷰만으로 받는 리뷰: ${histText(result.baseLoad)}\n추가 리뷰어까지 더하면: ${histText(result.load)}` : `\n팀당 받는 리뷰: ${histText(result.load)}`}
같은 팀원 둘이 같은 팀을 리뷰: ${st.teammateOverlap}건 · 서로 맞리뷰하는 팀 쌍: ${st.mutual}쌍${
  unknown.length ? `\n⚠ 수업 명단에 없는 학번이라 제외함 (${unknown.length}): ${esc(unknown.join(', '))}` : ''}${
  missing.length ? `\n⚠ 수업 명단에는 있지만 파일에 없는 학번 (${missing.length}): ${esc(missing.join(', '))}` : ''}</div>
      ${written ? '<p class="notice warn">이미 작성된 리뷰나 팀원 평가가 있습니다. 저장하면 <b>기존 리뷰, 반박, 팀원 평가가 모두 삭제</b>됩니다.</p>' : ''}
      <div class="actions"><button class="btn" id="setup-save" type="button">${written ? '기존 리뷰를 지우고 배정 저장' : '이 배정 저장'}</button><span class="state" role="status"></span></div>`;
    preview.querySelector('#setup-save').onclick = async () => {
      if (written && !confirm('기존 리뷰, 반박, 팀원 평가가 모두 삭제됩니다. 계속할까요?')) return;
      try {
        const onTeam = new Set(plan.teams.flatMap((x) => x.members));
        const teamNames = Object.fromEntries(Object.entries(plan.nameMap).filter(([sn]) => onTeam.has(sn)));
        await api.action('setup', { teams: plan.teams, assignments: plan.assignments, names: teamNames, reset: written });
        localStorage.setItem(namesKey(), JSON.stringify(plan.nameMap));
        flash = { selector: '#setup-state', text: `배정을 저장했습니다: ${plan.teams.length}팀, 리뷰 ${plan.assignments.length}건` };
        await refresh();
      } catch (e) { preview.querySelector('.state').className = 'state err'; preview.querySelector('.state').textContent = errorText(t, e, settings); }
    };
  };
  el.querySelector('#roster-file').onchange = compute;
  el.querySelector('#per').onchange = compute;

  // 2. materials
  el.querySelector('#materials-file').onchange = async (e) => {
    const note = el.querySelector('#materials-state');
    const rows = parseCsv(await e.target.files[0].text())
      .map((r) => ({ team_no: Number(r.team_no), youtube_url: r.youtube_url || null, report_url: r.report_url || null, slides_url: r.slides_url || null, code_url: r.code_url || null }))
      .filter((r) => admin.teams.some((x) => x.team_no === r.team_no));
    try {
      await api.action('materials', { rows });
      flash = { selector: '#materials-state', text: `${rows.length}팀의 평가 자료를 저장했습니다` };
      await refresh();
    } catch (err) { note.className = 'state err'; note.textContent = `${errorText(t, err, settings)} 링크는 http:// 또는 https://로 시작해야 합니다.`; }
  };

  // 3. settings
  el.querySelector('#settings').onsubmit = async (e) => {
    e.preventDefault();
    const form = new FormData(e.target), note = e.target.querySelector('.state');
    try {
      await api.action('settings', {
        open: form.has('open'), review_deadline: fromKstInput(form.get('review_deadline')), rebuttal_deadline: fromKstInput(form.get('rebuttal_deadline')), released: form.has('released'),
        member_open: form.has('member_open'), member_deadline: fromKstInput(form.get('member_deadline')),
        final_open: form.has('final_open'), final_deadline: fromKstInput(form.get('final_deadline')),
      });
      const onOff = (v) => (v ? '켜짐' : '꺼짐');
      flash = { selector: '#settings .state', text: `저장했습니다. 리뷰 시작 ${onOff(form.has('open'))} · 반박 시작 ${onOff(form.has('released'))} · 팀원 평가 ${onOff(form.has('member_open'))} · Finalist 리뷰 ${onOff(form.has('final_open'))}` };
      await refresh();
    } catch (err) { note.className = 'state err'; note.textContent = errorText(t, err, settings); }
  };

  el.querySelectorAll('[data-team-open]').forEach((b) => {
    b.onclick = async () => {
      const all = b.dataset.teamOpen === 'all', open = b.dataset.next === '1';
      try {
        await api.action('team_open', all ? { all: true, open } : { team_no: Number(b.dataset.teamOpen), open });
        flash = { selector: '#team-open-state .state', text: `${all ? '모든 팀' : `${b.dataset.teamOpen}팀`}의 리뷰 작성을 ${open ? '열었습니다' : '닫았습니다'}` };
        await refresh();
      } catch (err) { const note = el.querySelector('#team-open-state .state'); note.className = 'state err'; note.textContent = errorText(t, err, settings); }
    };
  });
  el.querySelector('#finals-form').onsubmit = async (e) => {
    e.preventDefault();
    const note = el.querySelector('#finals-state');
    const list = String(new FormData(e.target).get('teams')).split(/[\s,]+/).filter(Boolean).map(Number);
    const unknown = list.filter((no) => !admin.teams.some((x) => x.team_no === no));
    if (unknown.length || new Set(list).size !== list.length) { note.className = 'state err'; note.textContent = unknown.length ? `없는 팀 번호입니다: ${unknown.join(', ')}` : '같은 팀이 두 번 들어 있습니다.'; return; }
    const dropped = (admin.final_reviews ?? []).some((r) => !list.includes(r.team_no));
    if (dropped && !confirm('목록에서 빠지는 팀이 받은 Finalist 점수가 삭제됩니다. 계속할까요?')) return;
    try {
      await api.action('finals', { teams: list, criteria: (config.finalCriteria ?? config.criteria).length, reset: dropped });
      flash = { selector: '#finals-state', text: `Finalist ${list.length}팀을 저장했습니다` };
      await refresh();
    } catch (err) { note.className = 'state err'; note.textContent = errorText(t, err, settings); }
  };
  el.querySelectorAll('[data-final-open]').forEach((b) => {
    b.onclick = async () => {
      const all = b.dataset.finalOpen === 'all', open = b.dataset.next === '1';
      try {
        await api.action('final_team_open', all ? { all: true, open } : { team_no: Number(b.dataset.finalOpen), open });
        flash = { selector: '#final-open-state .state', text: `${all ? '모든 Finalist 팀' : `${b.dataset.finalOpen}팀`}의 점수 입력을 ${open ? '열었습니다' : '닫았습니다'}` };
        await refresh();
      } catch (err) { const note = el.querySelector('#final-open-state .state'); note.className = 'state err'; note.textContent = errorText(t, err, settings); }
    };
  });
  el.querySelectorAll('[data-export]').forEach((b) => { b.onclick = () => exportCsv(b.dataset.export); });
  showFlash(el);
}

function exportCsv(type) {
  const { admin } = state.data, n = names();
  const crit = state.config.criteria.slice(0, state.data.settings.criteria);
  let rows;
  if (type === 'teams') {
    rows = teamRows().map((x) => ({
      team: x.team_no, title: x.title, members: x.members.length, assigned: x.assigned, submitted: x.submitted, valid: x.valid,
      peer_score: x.peer === null ? '' : x.peer.toFixed(3),
      ...Object.fromEntries(crit.map((c, i) => [c.en.name, x.means[i] === null ? '' : x.means[i].toFixed(3)])), rebuttals: x.rebuttals,
    }));
  } else if (type === 'students') {
    rows = studentRows().map((s) => ({
      team: s.team_no ?? '', student_number: s.student_number, name: n[s.student_number] ?? '', email: s.email ?? '', registered: s.registered ? 'yes' : 'no',
      assigned: s.assigned, submitted: s.submitted, drafts: s.drafts, invalid: s.invalid, diligence_mean: s.diligence === null ? '' : s.diligence.toFixed(2),
    }));
  } else if (type === 'finals') {
    const fc = finalCriteria(), teamOf = new Map(admin.roster.map((r) => [r.student_number, r.team_no]));
    const seq = new Map((admin.final_teams ?? []).map((f) => [f.team_no, f.seq]));
    rows = (admin.final_reviews ?? []).map((r) => ({
      order: seq.get(r.team_no) ?? '', finalist_team: r.team_no, reviewer_student_number: r.reviewer, reviewer_name: n[r.reviewer] ?? '', reviewer_team: teamOf.get(r.reviewer) ?? '',
      ...Object.fromEntries(fc.map((c, i) => [c.en.name, r.scores[i] ?? ''])), mean: reviewScore(r.scores).toFixed(3), updated_at: r.updated_at,
    })).sort((a, b) => a.order - b.order);
  } else if (type === 'members') {
    rows = memberTeams().flatMap((t) => t.evals.map((e) => ({
      team: t.team_no, rater_student_number: e.rater, rater_name: n[e.rater] ?? '', ratee_student_number: e.ratee, ratee_name: n[e.ratee] ?? '',
      self: e.rater === e.ratee ? 'yes' : '', score: e.score, comment: e.comment, updated_at: e.updated_at,
    }))).sort((a, b) => a.team - b.team);
  } else {
    const teamOf = new Map(admin.roster.map((r) => [r.student_number, r.team_no]));
    rows = admin.reviews.map((r) => ({
      reviewed_team: r.team_no, reviewer_no: r.reviewer_no, reviewer_student_number: r.reviewer, reviewer_name: n[r.reviewer] ?? '',
      reviewer_team: teamOf.get(r.reviewer) ?? '', status: r.status,
      ...Object.fromEntries(crit.map((c, i) => [c.en.name, r.scores[i] ?? ''])),
      strengths: r.strengths, weaknesses: r.weaknesses, submitted_at: r.submitted_at ?? '',
      invalid: r.invalid ? 'yes' : '', invalid_reason: r.invalid_reason, diligence: r.diligence ?? '', admin_note: r.admin_note,
    }));
  }
  download(`${state.config.prefix}-peer-review-${type}.csv`, toCsv(rows));
}

function teamDetail(el, teamNo) {
  const { data, api, t } = state;
  const { admin } = data;
  const team = admin.teams.find((x) => x.team_no === teamNo);
  if (!team) { el.innerHTML = '<p class="card">팀을 찾을 수 없습니다.</p>'; return; }
  const teamOf = new Map(admin.roster.map((r) => [r.student_number, r.team_no]));
  const reviews = admin.reviews.filter((r) => r.team_no === teamNo);
  const rebuttals = admin.rebuttals.filter((b) => b.team_no === teamNo);
  el.innerHTML = `<p><a href="#/admin">← 관리자</a></p><p class="tag">${teamNo}팀 · ${esc(team.members.map(who).join(', '))}</p>
    <h1 class="page-title">${esc(team.title)}</h1>${materialsHtml(team)}
    ${rebuttals.length ? `<section class="card"><h2>팀의 반박</h2>${rebuttals.map((b) => `<p class="body-label">반박 ${b.pos}${b.reviewer_no ? ` → 리뷰어 ${b.reviewer_no}` : ''}</p><p class="body-text">${esc(b.body)}</p>`).join('')}</section>` : ''}
    ${reviews.map((r) => reviewCardHtml(r,
      `<span class="small"> · ${esc(who(r.reviewer))}, ${teamOf.get(r.reviewer) ? `${teamOf.get(r.reviewer)}팀` : '팀 없음'}</span>
       <span class="badge ${r.status}">${esc(t.status[r.status])}</span> ${r.invalid ? '<span class="badge bad">무효</span>' : ''}`,
      r.status === 'none' ? '' : `<form class="grade" data-id="${esc(r.id)}"><div class="row">
        <div class="fit"><label class="check"><input type="checkbox" name="invalid" ${r.invalid ? 'checked' : ''}> 무효 처리</label></div>
        <div><label class="small">무효 사유</label><input type="text" name="invalid_reason" value="${esc(r.invalid_reason)}"></div>
        <div class="fit" style="width:110px"><label class="small">성실도 (0~5)</label><input type="number" name="diligence" min="0" max="5" step="1" value="${r.diligence ?? ''}"></div>
        <div><label class="small">메모 (교수자만 봄)</label><input type="text" name="admin_note" value="${esc(r.admin_note)}"></div>
        <div class="fit"><button class="btn ghost" type="submit">저장</button></div></div><span class="state" role="status"></span></form>`)).join('')}`;
  el.querySelectorAll('form.grade').forEach((f) => {
    f.onsubmit = async (e) => {
      e.preventDefault();
      const form = new FormData(f), note = f.querySelector('.state');
      const patch = {
        invalid: form.has('invalid'), invalid_reason: form.get('invalid_reason'),
        diligence: form.get('diligence') === '' ? null : Number(form.get('diligence')), admin_note: form.get('admin_note'),
      };
      try {
        await api.action('grade', { assignment_id: f.dataset.id, ...patch });
        Object.assign(admin.reviews.find((r) => r.id === f.dataset.id), patch);
        flash = { selector: `form.grade[data-id="${f.dataset.id}"] .state`, text: '저장했습니다' };
        redraw();
      } catch (err) { note.className = 'state err'; note.textContent = errorText(t, err, data.settings); }
    };
  });
  showFlash(el);
}
