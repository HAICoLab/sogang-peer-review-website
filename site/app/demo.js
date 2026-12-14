// Practice mode (open the course page with ?demo): the real pages running on made-up data.
// Nothing reaches the server. What is typed stays in this browser tab until it is closed or reset.
// The checks below repeat the server's rules so the pages respond the way the real site does.

const VIDEO = 'https://youtu.be/aqz-KE-bpKQ'; // a freely licensed sample film, standing in for a presentation
const PDF = 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf';

const teams = [
  [2, 'Menu Decoder: Explaining Korean Restaurant Menus to Visitors'],
  [5, 'Lecture Recap: Turning Class Recordings into Study Notes'],
  [8, 'Polite or Not? Checking the Tone of Emails to Professors'],
  [11, 'Rhyme Finder: An AI Helper for Writing Song Lyrics'],
  [14, 'Sign Sense: Reading Subway Notices for Foreign Residents'],
  [17, 'Quiet Hours: Finding an Empty Study Room on Campus'],
];

const received = [
  { reviewer_no: 1, scores: [4, 4, 3, 4],
    strengths: ['The problem is concrete: the three real chat messages at 1:20 show clearly why tone is hard to judge.', 'The demo at 6:40 ran live and showed both the input and the explanation the tool gave.'],
    weaknesses: ['Only five test messages were checked (report p. 4), so it is hard to tell how well it works in general.', 'The before-and-after comparison was shown for one case only. Two or three more would be convincing.'] },
  { reviewer_no: 2, scores: [5, 3, 3, 3],
    strengths: ['You explained who needs this and when, which made the goal easy to follow.', 'The report lists the prompts you tried and why you changed them (p. 3).'],
    weaknesses: ['The video does not show a case where the tool was wrong, so the limits are unclear.', 'It is not clear which parts were built by the team and which came straight from the AI.'] },
  { reviewer_no: 3, scores: [4, 4, 2, 3],
    strengths: ['The interface is simple and the result appears in a few seconds (4:15).', 'The slides separate the problem, the method and the result clearly.'],
    weaknesses: ['There is no stated standard for a correct answer, so the check at 9:00 reads as an impression.', 'The improvement section says what changed but not whether the result got better.'] },
];

// 23:59 KST a few days from now, so the practice deadline reads like a real one.
const endOfDay = (days) => {
  const kst = new Date(Date.now() + 9 * 36e5 + days * 864e5);
  return new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate(), 14, 59)).toISOString();
};

function fresh() {
  return {
    signedIn: false, released: false, rebuttals: [], memberEval: {}, // starts at the sign-in page, like the real site
    reviews: Object.fromEntries(teams.map(([no]) => [`demo-${no}`, { status: 'none', scores: [], strengths: [], weaknesses: [] }])),
  };
}

export function demoApi(config) {
  const key = `pr-demo-${config.prefix}`;
  const load = () => JSON.parse(sessionStorage.getItem(key) ?? 'null') ?? fresh();
  const save = (s) => sessionStorage.setItem(key, JSON.stringify(s));
  const pause = () => new Promise((done) => setTimeout(done, 250)); // feels like a round trip to the server
  const settings = (s) => ({
    open: true, released: s.released, review_closed: false, rebuttal_closed: false,
    review_deadline: endOfDay(3), rebuttal_deadline: endOfDay(5),
    criteria: config.criteria.length, min_items: config.minItems ?? 2, max_items: 4, item_min: 15, item_max: 200,
    final_criteria: config.finalCriteria?.length ?? config.criteria.length + 1,
  });

  // Same rules as pr_points in the SQL.
  const points = (items, submit, rule) => {
    if (!Array.isArray(items) || items.length > rule.max_items || items.some((x) => typeof x !== 'string' || x.length > rule.item_max)) throw new Error('pr:length');
    if (!submit) return items;
    const cleaned = items.map((x) => x.trim()).filter(Boolean);
    if (cleaned.length < rule.min_items || cleaned.some((x) => x.length < rule.item_min)) throw new Error('pr:length');
    return cleaned;
  };

  return {
    demo: true,
    dev: false,
    recovery: () => false,
    linkExpired: false,
    demoStage: () => load().released,
    demoSetStage: (released) => { const s = load(); s.released = released; save(s); },
    demoReset: () => sessionStorage.removeItem(key),
    user: async () => (load().signedIn ? 'demo.student@example.com' : null),
    signIn: async () => { const s = load(); s.signedIn = true; save(s); },
    signOut: async () => { const s = load(); s.signedIn = false; save(s); },
    resetPassword: async () => { await pause(); },
    setPassword: async () => {},
    read: async () => {
      const s = load();
      return {
        course_code: config.courseCode, role: 'student', team_no: 1, settings: settings(s),
        assignments: teams.slice(0, config.reviewsPerStudent ?? 5).map(([no, title]) => ({ id: `demo-${no}`, team_no: no, title, youtube_url: config.inPerson ? null : VIDEO, report_url: PDF, slides_url: no % 2 ? PDF : null, code_url: config.inPerson ? 'https://github.com/' : null, ...s.reviews[`demo-${no}`] })),
        my_team: { team_no: 1, title: 'Read It Right: A Tone Checker for Group Chat Messages', members: ['Alex Kim', 'Jamie Park', 'Morgan Lee'] },
        member_eval: { deadline: endOfDay(5), closed: false, members: ['Alex Kim', 'Jamie Park', 'Morgan Lee'].map((name, i) => ({ key: i + 1, name, self: i === 0, score: s.memberEval?.[i + 1]?.score ?? null, comment: s.memberEval?.[i + 1]?.comment ?? '' })) },
        ...(config.finalCriteria ? { finals: { deadline: endOfDay(5), closed: false, teams: [teams[3], teams[0], teams[5]].filter(Boolean).map(([no, title], i) => ({ team_no: no, seq: i + 1, title, youtube_url: null, report_url: PDF, slides_url: PDF, code_url: null, locked: false, own: no === 1, scores: s.finals?.[no] ?? null })) } } : {}),
        ...(s.released ? { team: { team_no: 1, title: 'Read It Right: A Tone Checker for Group Chat Messages', reviews: received, rebuttals: s.rebuttals } } : {}),
      };
    },
    action: async (action, payload) => {
      await pause();
      const s = load(), rule = settings(s);
      if (action === 'save_review') {
        const r = s.reviews[payload.assignment_id];
        if (!r) throw new Error('pr:auth');
        const submit = payload.submit === true;
        if (r.status === 'submitted' && !submit) return { status: 'submitted' };
        const scores = payload.scores;
        if (!Array.isArray(scores) || scores.length !== rule.criteria || scores.some((v) => v !== null && ![1, 2, 3, 4, 5].includes(v)) || (submit && scores.includes(null))) throw new Error('pr:scores');
        const strengths = points(payload.strengths, submit, rule), weaknesses = points(payload.weaknesses, submit, rule);
        Object.assign(r, { status: submit ? 'submitted' : 'draft', scores, strengths, weaknesses });
        save(s);
        return { status: r.status };
      }
      if (action === 'save_rebuttal') {
        if (!s.released) throw new Error('pr:auth');
        if (!Array.isArray(payload.items) || payload.items.some((x) => ![1, 2, 3].includes(x.pos) || String(x.body ?? '').length > 5000)) throw new Error('pr:invalid');
        s.rebuttals = payload.items.map((x) => ({ pos: x.pos, reviewer_no: x.reviewer_no ?? null, body: x.body ?? '' }));
        save(s);
        return { ok: true };
      }
      if (action === 'save_final') {
        const n = config.finalCriteria?.length ?? 0;
        if (!Array.isArray(payload.scores) || payload.scores.length !== n || payload.scores.some((v) => ![1, 2, 3, 4, 5].includes(v))) throw new Error('pr:scores');
        if (payload.team_no === 1) throw new Error('pr:auth');
        s.finals = { ...s.finals, [payload.team_no]: payload.scores };
        save(s);
        return { ok: true };
      }
      if (action === 'save_member_eval') {
        const items = payload.items;
        if (!Array.isArray(items) || items.some((x) => String(x.comment ?? '').length > 1000)) throw new Error('pr:invalid');
        if (items.length !== 3 || items.some((x) => ![1, 2, 3, 4, 5].includes(x.score)) || [1, 2, 3].some((k) => !items.some((x) => x.key === k))) throw new Error('pr:member_scores');
        s.memberEval = Object.fromEntries(items.map((x) => [x.key, { score: x.score, comment: String(x.comment ?? '').trim() }]));
        save(s);
        return { ok: true };
      }
      throw new Error('pr:auth');
    },
  };
}
