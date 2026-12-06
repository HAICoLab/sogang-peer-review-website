// Review assignment: every reviewer gets `perReviewer` teams other than their own,
// team loads stay within 1 of each other, teammates are spread over different teams,
// and mutual pairs (A reviews B while B reviews A) are avoided where possible.
// Reviewers without a team (they did not submit a project) are extra: the teams are first
// covered by team members alone, then the extra reviews go to the teams with the fewest,
// so a team does not end up short when an extra reviewer never writes.

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(arr, rand) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function attempt(reviewers, teamIds, perReviewer, seed, startLoad = null) {
  const rand = rng(seed);
  const load = new Map(teamIds.map((t) => [t, startLoad?.get(t) ?? 0]));
  const picks = new Map(reviewers.map((r) => [r.studentNo, []]));
  const teamReviews = new Map(); // reviewer's own team -> Map(reviewed team -> count)
  const key = (r) => r.teamId ?? `solo:${r.studentNo}`;
  for (let round = 0; round < perReviewer; round++) {
    for (const r of shuffle(reviewers, rand)) {
      const mine = picks.get(r.studentNo);
      const byMyTeam = teamReviews.get(key(r)) ?? new Map();
      let best = null, bestCost = Infinity;
      for (const t of teamIds) {
        if (t === r.teamId || mine.includes(t)) continue;
        const mutual = r.teamId != null && (teamReviews.get(t)?.get(r.teamId) ?? 0) > 0 ? 1 : 0;
        const cost = load.get(t) * 100 + (byMyTeam.get(t) ?? 0) * 30 + mutual * 10 + rand();
        if (cost < bestCost) { bestCost = cost; best = t; }
      }
      mine.push(best);
      load.set(best, load.get(best) + 1);
      byMyTeam.set(best, (byMyTeam.get(best) ?? 0) + 1);
      teamReviews.set(key(r), byMyTeam);
    }
  }
  return { picks, load, teamReviews };
}

export function stats(result, reviewers) {
  const loads = [...result.load.values()];
  let teammateOverlap = 0, mutual = 0;
  for (const [team, reviewed] of result.teamReviews) {
    for (const [t, n] of reviewed) {
      if (n > 1) teammateOverlap += n - 1;
      if (typeof team === 'number' && t > team && (result.teamReviews.get(t)?.get(team) ?? 0) > 0) mutual++;
    }
  }
  const hist = {};
  for (const l of loads) hist[l] = (hist[l] ?? 0) + 1;
  return { total: loads.reduce((a, b) => a + b, 0), min: Math.min(...loads), max: Math.max(...loads), hist, teammateOverlap, mutual };
}

function best(reviewers, teamIds, perReviewer, seed, tries, startLoad = null) {
  let top = null, topScore = Infinity;
  for (let i = 0; i < tries; i++) {
    const res = attempt(reviewers, teamIds, perReviewer, seed + i, startLoad);
    const s = stats(res, reviewers);
    const score = (s.max - s.min) * 1000 + s.teammateOverlap * 50 + s.mutual;
    if (score < topScore) { topScore = score; top = res; }
  }
  return top;
}

export function assign(reviewers, teamIds, perReviewer = 5, seed = 2112, tries = 300) {
  const members = reviewers.filter((r) => r.teamId != null), extras = reviewers.filter((r) => r.teamId == null);
  const base = best(members, teamIds, perReviewer, seed, tries);
  const extra = extras.length ? best(extras, teamIds, perReviewer, seed + tries, tries, base.load) : null;
  const combined = {
    picks: new Map([...base.picks, ...(extra?.picks ?? [])]),
    load: extra?.load ?? base.load,
    baseLoad: base.load,
    teamReviews: new Map([...base.teamReviews, ...(extra?.teamReviews ?? [])]),
  };
  // Reviewer numbers shown to a team are shuffled so they carry no information.
  const rand = rng(seed ^ 0x9e3779b9);
  const byTeam = new Map(teamIds.map((t) => [t, []]));
  for (const [studentNo, teams] of combined.picks) for (const t of teams) byTeam.get(t).push(studentNo);
  const rows = [];
  for (const [teamId, list] of byTeam) {
    shuffle(list, rand).forEach((studentNo, i) => rows.push({ studentNo, teamId, reviewerNo: i + 1 }));
  }
  return { rows, result: combined };
}
