import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assign } from '../site/app/assign.js';

const spread = (load) => Math.max(...load.values()) - Math.min(...load.values());

test('team members cover every team evenly before extra reviewers are added', () => {
  const reviewers = [];
  for (let team = 1; team <= 10; team++) for (let m = 0; m < 3; m++) reviewers.push({ studentNo: `${team}-${m}`, teamId: team });
  for (let i = 0; i < 4; i++) reviewers.push({ studentNo: `extra-${i}`, teamId: null });
  const { rows, result } = assign(reviewers, [...Array(10)].map((_, i) => i + 1), 4, 7, 50);

  assert.ok(spread(result.baseLoad) <= 1, 'members alone give each team an even load');
  assert.equal([...result.baseLoad.values()].reduce((a, b) => a + b, 0), 30 * 4, 'base load counts member reviews only');
  assert.ok(spread(result.load) <= 1, 'extra reviews go to the teams with the fewest');
  for (const [team, n] of result.load) assert.ok(n >= result.baseLoad.get(team), 'extras only add to a team');
  assert.equal(rows.length, 34 * 4);
  assert.ok(rows.every((x) => !x.studentNo.startsWith(`${x.teamId}-`)), 'nobody reviews their own team');
});
