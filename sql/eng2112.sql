-- ENG2112 PEER REVIEW ADD-ON.
-- Run in the Supabase project that already hosts the ENG2112 team-building classroom.
-- It adds pr_* tables to eng2112_private and two RPCs. Existing tables, data and functions are
-- not changed. Safe to run again: tables are kept and only the functions are replaced.
begin;
do $$ begin
  if to_regclass('eng2112_private.roster') is null or to_regclass('eng2112_private.profiles') is null then
    raise exception 'This project does not host the ENG2112 classroom. No changes were applied.';
  end if;
end $$;

create table if not exists eng2112_private.pr_settings (
  id boolean primary key default true check (id),
  open boolean not null default false,          -- students see their assignments and can write
  review_deadline timestamptz,
  rebuttal_deadline timestamptz,
  released boolean not null default false,
  criteria integer not null default 4,
  min_items integer not null default 2,
  max_items integer not null default 4,
  item_min integer not null default 15,
  item_max integer not null default 200
);
insert into eng2112_private.pr_settings default values on conflict do nothing;

create table if not exists eng2112_private.pr_teams (
  team_no integer primary key,
  title text not null check (length(title) between 1 and 300),
  youtube_url text,
  report_url text,
  slides_url text
);
create table if not exists eng2112_private.pr_team_members (
  student_number text primary key references eng2112_private.roster(student_number),
  team_no integer not null references eng2112_private.pr_teams(team_no) on delete cascade
);
-- A member's name, shown to that member's own team and to nobody else.
alter table eng2112_private.pr_team_members add column if not exists name text;
-- Link to the team's code repository, for courses that ask for one.
alter table eng2112_private.pr_teams add column if not exists code_url text;
-- A course with presentations in class opens each team for review after it has presented.
-- Elsewhere every team stays open and the course-wide switch alone decides.
alter table eng2112_private.pr_teams add column if not exists open boolean not null default true;
-- Reviewers are keyed by student number, so a student who has not registered yet can
-- still be assigned and will see the reviews after enrolling.
create table if not exists eng2112_private.pr_assignments (
  id uuid primary key default gen_random_uuid(),
  reviewer text not null references eng2112_private.roster(student_number),
  team_no integer not null references eng2112_private.pr_teams(team_no) on delete cascade,
  reviewer_no integer not null,
  unique (reviewer, team_no),
  unique (team_no, reviewer_no)
);
create table if not exists eng2112_private.pr_reviews (
  assignment_id uuid primary key references eng2112_private.pr_assignments(id) on delete cascade,
  scores jsonb not null default '[]',
  strengths jsonb not null default '[]',
  weaknesses jsonb not null default '[]',
  status text not null default 'draft' check (status in ('draft','submitted')),
  submitted_at timestamptz,
  updated_at timestamptz not null default now(),
  invalid boolean not null default false,
  invalid_reason text not null default '',
  diligence integer check (diligence between 0 and 5),
  admin_note text not null default ''
);
create table if not exists eng2112_private.pr_rebuttals (
  team_no integer not null references eng2112_private.pr_teams(team_no) on delete cascade,
  pos integer not null check (pos between 1 and 3),
  reviewer_no integer,
  body text not null default '' check (length(body) <= 5000),
  updated_at timestamptz not null default now(),
  primary key (team_no, pos)
);

-- Teammates rate one another's contribution, and their own. What a student gave is shown
-- back to that student only; what a student received is read by the instructor alone.
alter table eng2112_private.pr_settings add column if not exists member_open boolean not null default false;
alter table eng2112_private.pr_settings add column if not exists member_deadline timestamptz;
create table if not exists eng2112_private.pr_member_evals (
  rater text not null references eng2112_private.roster(student_number),
  ratee text not null references eng2112_private.roster(student_number),
  score integer not null check (score between 1 and 5),
  comment text not null default '' check (length(comment) <= 1000),
  updated_at timestamptz not null default now(),
  primary key (rater, ratee)
);

-- Finalists: the teams chosen to present again, in presentation order. Every student
-- scores each of them (never their own team) on the course's finalist criteria, with no
-- written comment. Only the instructor reads the scores.
alter table eng2112_private.pr_settings add column if not exists final_open boolean not null default false;
alter table eng2112_private.pr_settings add column if not exists final_deadline timestamptz;
alter table eng2112_private.pr_settings add column if not exists final_criteria integer check (final_criteria between 1 and 10);
create table if not exists eng2112_private.pr_final_teams (
  team_no integer primary key references eng2112_private.pr_teams(team_no) on delete cascade,
  seq integer not null unique,
  open boolean not null default true
);
create table if not exists eng2112_private.pr_final_reviews (
  reviewer text not null references eng2112_private.roster(student_number),
  team_no integer not null references eng2112_private.pr_final_teams(team_no) on delete cascade,
  scores jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (reviewer, team_no)
);

alter table eng2112_private.pr_settings enable row level security;
alter table eng2112_private.pr_member_evals enable row level security;
alter table eng2112_private.pr_final_teams enable row level security;
alter table eng2112_private.pr_final_reviews enable row level security;
alter table eng2112_private.pr_teams enable row level security;
alter table eng2112_private.pr_team_members enable row level security;
alter table eng2112_private.pr_assignments enable row level security;
alter table eng2112_private.pr_reviews enable row level security;
alter table eng2112_private.pr_rebuttals enable row level security;
revoke all on all tables in schema eng2112_private from public, anon, authenticated;

-- Checks a list of written points. With submit, blank points are dropped and the rest
-- must meet the count and length rules.
create or replace function eng2112_private.pr_points(items jsonb, submit boolean) returns jsonb
language plpgsql stable set search_path='' as $$
declare s eng2112_private.pr_settings; cleaned jsonb;
begin
  select * into s from eng2112_private.pr_settings;
  if items is null or jsonb_typeof(items) <> 'array' or jsonb_array_length(items) > s.max_items
    or exists (select 1 from jsonb_array_elements(items) e where jsonb_typeof(e) <> 'string')
    or exists (select 1 from jsonb_array_elements_text(items) t where length(t) > s.item_max) then
    raise exception 'pr:length';
  end if;
  if not submit then return items; end if;
  select coalesce(jsonb_agg(btrim(t) order by n), '[]'::jsonb) into cleaned
    from jsonb_array_elements_text(items) with ordinality x(t, n) where btrim(t) <> '';
  if jsonb_array_length(cleaned) < s.min_items
    or exists (select 1 from jsonb_array_elements_text(cleaned) t where length(t) < s.item_min) then
    raise exception 'pr:length';
  end if;
  return cleaned;
end $$;

create or replace function public.eng2112_pr_read() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare me eng2112_private.profiles; s eng2112_private.pr_settings; my_team integer; result jsonb;
begin
  if auth.uid() is null then raise exception 'pr:auth'; end if;
  select * into me from eng2112_private.profiles where id = auth.uid();
  if me.id is null then return jsonb_build_object('course_code', 'ENG2112', 'enrollment_required', true); end if;
  select * into s from eng2112_private.pr_settings;
  select team_no into my_team from eng2112_private.pr_team_members where student_number = me.student_number;

  result := jsonb_build_object(
    'course_code', 'ENG2112',
    'role', me.role,
    'team_no', my_team,
    'settings', jsonb_build_object(
      'open', s.open, 'review_deadline', s.review_deadline, 'rebuttal_deadline', s.rebuttal_deadline, 'released', s.released,
      'review_closed', s.review_deadline is not null and now() > s.review_deadline,
      'rebuttal_closed', s.rebuttal_deadline is not null and now() > s.rebuttal_deadline,
      'criteria', s.criteria, 'min_items', s.min_items, 'max_items', s.max_items,
      'item_min', s.item_min, 'item_max', s.item_max,
      'member_open', s.member_open, 'member_deadline', s.member_deadline,
      'final_open', s.final_open, 'final_deadline', s.final_deadline,
      'final_criteria', coalesce(s.final_criteria, s.criteria + 1)),
    'assignments', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'team_no', t.team_no, 'title', t.title,
        'youtube_url', t.youtube_url, 'report_url', t.report_url, 'slides_url', t.slides_url, 'code_url', t.code_url, 'locked', not t.open,
        'status', coalesce(r.status, 'none'), 'scores', coalesce(r.scores, '[]'::jsonb),
        'strengths', coalesce(r.strengths, '[]'::jsonb), 'weaknesses', coalesce(r.weaknesses, '[]'::jsonb)
      ) order by t.team_no)
      from eng2112_private.pr_assignments a
      join eng2112_private.pr_teams t on t.team_no = a.team_no
      left join eng2112_private.pr_reviews r on r.assignment_id = a.id
      where a.reviewer = me.student_number and s.open), '[]'::jsonb));

  -- A student sees their own team: its number, title and the names of its members.
  if my_team is not null then
    result := result || jsonb_build_object('my_team', jsonb_build_object(
      'team_no', my_team,
      'title', (select title from eng2112_private.pr_teams where team_no = my_team),
      'members', (select jsonb_agg(m.name order by m.name) from eng2112_private.pr_team_members m where m.team_no = my_team)));
  end if;

  -- Teammate evaluation, for teams of two or more: the members to rate (by a position in
  -- the team, never a student number) and what this student has given so far.
  if my_team is not null and s.member_open
     and (select count(*) from eng2112_private.pr_team_members where team_no = my_team) > 1 then
    result := result || jsonb_build_object('member_eval', jsonb_build_object(
      'deadline', s.member_deadline,
      'closed', s.member_deadline is not null and now() > s.member_deadline,
      'members', (select jsonb_agg(jsonb_build_object(
          'key', x.k, 'name', x.name, 'self', x.student_number = me.student_number,
          'score', e.score, 'comment', coalesce(e.comment, '')) order by x.k)
        from (select m.student_number, m.name, row_number() over (order by m.student_number) as k
              from eng2112_private.pr_team_members m where m.team_no = my_team) x
        left join eng2112_private.pr_member_evals e on e.rater = me.student_number and e.ratee = x.student_number)));
  end if;

  -- Finalist review: the finalists in presentation order, with this student's own scores.
  -- A student does not score their own team.
  if s.final_open and me.role <> 'admin' and exists (select 1 from eng2112_private.pr_final_teams) then
    result := result || jsonb_build_object('finals', jsonb_build_object(
      'deadline', s.final_deadline,
      'closed', s.final_deadline is not null and now() > s.final_deadline,
      'teams', (select jsonb_agg(jsonb_build_object(
          'team_no', t.team_no, 'seq', f.seq, 'title', t.title,
          'youtube_url', t.youtube_url, 'report_url', t.report_url, 'slides_url', t.slides_url, 'code_url', t.code_url,
          'locked', not f.open, 'own', t.team_no is not distinct from my_team, 'scores', r.scores) order by f.seq)
        from eng2112_private.pr_final_teams f join eng2112_private.pr_teams t on t.team_no = f.team_no
        left join eng2112_private.pr_final_reviews r on r.team_no = f.team_no and r.reviewer = me.student_number)));
  end if;

  -- What a team sees about its reviewers is the reviewer number and nothing else:
  -- no student number, account, assignment id or timestamp.
  if my_team is not null and s.released then
    result := result || jsonb_build_object('team', jsonb_build_object(
      'team_no', my_team,
      'title', (select title from eng2112_private.pr_teams where team_no = my_team),
      'reviews', coalesce((select jsonb_agg(jsonb_build_object(
          'reviewer_no', a.reviewer_no, 'scores', r.scores, 'strengths', r.strengths, 'weaknesses', r.weaknesses
        ) order by a.reviewer_no)
        from eng2112_private.pr_assignments a join eng2112_private.pr_reviews r on r.assignment_id = a.id
        where a.team_no = my_team and r.status = 'submitted' and not r.invalid), '[]'::jsonb),
      'rebuttals', coalesce((select jsonb_agg(jsonb_build_object('pos', b.pos, 'reviewer_no', b.reviewer_no, 'body', b.body) order by b.pos)
        from eng2112_private.pr_rebuttals b where b.team_no = my_team), '[]'::jsonb)));
  end if;

  if me.role = 'admin' then
    result := result || jsonb_build_object('admin', jsonb_build_object(
      'teams', coalesce((select jsonb_agg(to_jsonb(t) || jsonb_build_object('members',
          coalesce((select jsonb_agg(m.student_number order by m.student_number) from eng2112_private.pr_team_members m where m.team_no = t.team_no), '[]'::jsonb)
        ) order by t.team_no) from eng2112_private.pr_teams t), '[]'::jsonb),
      'roster', coalesce((select jsonb_agg(jsonb_build_object(
          'student_number', r.student_number, 'registered', r.claimed_by is not null,
          'email', (select u.email from auth.users u where u.id = r.claimed_by),
          'team_no', m.team_no, 'name', m.name) order by r.student_number)
        from eng2112_private.roster r left join eng2112_private.pr_team_members m on m.student_number = r.student_number
        where r.role = 'student'), '[]'::jsonb),
      'reviews', coalesce((select jsonb_agg(jsonb_build_object(
          'id', a.id, 'team_no', a.team_no, 'reviewer_no', a.reviewer_no, 'reviewer', a.reviewer,
          'status', coalesce(r.status, 'none'), 'scores', coalesce(r.scores, '[]'::jsonb),
          'strengths', coalesce(r.strengths, '[]'::jsonb), 'weaknesses', coalesce(r.weaknesses, '[]'::jsonb),
          'submitted_at', r.submitted_at, 'invalid', coalesce(r.invalid, false),
          'invalid_reason', coalesce(r.invalid_reason, ''), 'diligence', r.diligence, 'admin_note', coalesce(r.admin_note, '')
        ) order by a.team_no, a.reviewer_no)
        from eng2112_private.pr_assignments a left join eng2112_private.pr_reviews r on r.assignment_id = a.id), '[]'::jsonb),
      'rebuttals', coalesce((select jsonb_agg(to_jsonb(b) order by b.team_no, b.pos)
        from eng2112_private.pr_rebuttals b where btrim(b.body) <> ''), '[]'::jsonb),
      'member_evals', coalesce((select jsonb_agg(jsonb_build_object(
          'rater', e.rater, 'ratee', e.ratee, 'score', e.score, 'comment', e.comment, 'updated_at', e.updated_at)
          order by e.rater, e.ratee)
        from eng2112_private.pr_member_evals e), '[]'::jsonb),
      'final_teams', coalesce((select jsonb_agg(jsonb_build_object('team_no', f.team_no, 'seq', f.seq, 'open', f.open) order by f.seq)
        from eng2112_private.pr_final_teams f), '[]'::jsonb),
      'final_reviews', coalesce((select jsonb_agg(jsonb_build_object(
          'reviewer', r.reviewer, 'team_no', r.team_no, 'scores', r.scores, 'updated_at', r.updated_at) order by r.team_no, r.reviewer)
        from eng2112_private.pr_final_reviews r), '[]'::jsonb)));
  end if;
  return result;
end $$;

-- Errors are raised as short keys (pr:closed, pr:scores, ...) that the page translates.
create or replace function public.eng2112_pr_action(action text, payload jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  me eng2112_private.profiles; s eng2112_private.pr_settings; a eng2112_private.pr_assignments;
  my_team integer; submit boolean; scores jsonb; strengths jsonb; weaknesses jsonb;
  current_status text; item jsonb; no integer;
begin
  if auth.uid() is null then raise exception 'pr:auth'; end if;
  select * into me from eng2112_private.profiles where id = auth.uid();
  if me.id is null then raise exception 'pr:auth'; end if;
  select * into s from eng2112_private.pr_settings;

  if action = 'save_review' then
    select * into a from eng2112_private.pr_assignments
      where id::text = payload->>'assignment_id' and reviewer = me.student_number;
    if a.id is null then raise exception 'pr:auth'; end if;
    if not s.open or (s.review_deadline is not null and now() > s.review_deadline) then raise exception 'pr:closed'; end if;
    if not (select t.open from eng2112_private.pr_teams t where t.team_no = a.team_no) then raise exception 'pr:team_closed'; end if;
    submit := coalesce((payload->>'submit')::boolean, false);
    select status into current_status from eng2112_private.pr_reviews where assignment_id = a.id;
    -- A submitted review is only ever replaced by another complete one.
    if current_status = 'submitted' and not submit then return jsonb_build_object('status', 'submitted'); end if;

    scores := payload->'scores';
    if scores is null or jsonb_typeof(scores) <> 'array' or jsonb_array_length(scores) <> s.criteria
      or exists (select 1 from jsonb_array_elements(scores) e
                 where jsonb_typeof(e) not in ('number', 'null') or (jsonb_typeof(e) = 'number' and e::text !~ '^[1-5]$'))
      or (submit and exists (select 1 from jsonb_array_elements(scores) e where jsonb_typeof(e) = 'null')) then
      raise exception 'pr:scores';
    end if;
    strengths := eng2112_private.pr_points(payload->'strengths', submit);
    weaknesses := eng2112_private.pr_points(payload->'weaknesses', submit);

    insert into eng2112_private.pr_reviews (assignment_id, scores, strengths, weaknesses, status, submitted_at)
    values (a.id, scores, strengths, weaknesses, case when submit then 'submitted' else 'draft' end, case when submit then now() end)
    on conflict (assignment_id) do update set
      scores = excluded.scores, strengths = excluded.strengths, weaknesses = excluded.weaknesses,
      status = excluded.status, updated_at = now(),
      submitted_at = coalesce(excluded.submitted_at, eng2112_private.pr_reviews.submitted_at);
    return jsonb_build_object('status', case when submit then 'submitted' else 'draft' end);

  elsif action = 'save_rebuttal' then
    select team_no into my_team from eng2112_private.pr_team_members where student_number = me.student_number;
    if my_team is null or not s.released then raise exception 'pr:auth'; end if;
    if s.rebuttal_deadline is not null and now() > s.rebuttal_deadline then raise exception 'pr:closed'; end if;
    if jsonb_typeof(payload->'items') is distinct from 'array' then raise exception 'pr:invalid'; end if;
    for item in select * from jsonb_array_elements(payload->'items') loop
      if (item->>'pos') !~ '^[1-3]$' or length(coalesce(item->>'body', '')) > 5000 then raise exception 'pr:invalid'; end if;
      no := case when (item->>'reviewer_no') ~ '^\d+$' then (item->>'reviewer_no')::integer end;
      if not exists (select 1 from eng2112_private.pr_assignments x where x.team_no = my_team and x.reviewer_no = no) then no := null; end if;
      insert into eng2112_private.pr_rebuttals (team_no, pos, reviewer_no, body)
      values (my_team, (item->>'pos')::integer, no, coalesce(item->>'body', ''))
      on conflict (team_no, pos) do update set reviewer_no = excluded.reviewer_no, body = excluded.body, updated_at = now();
    end loop;
    return jsonb_build_object('ok', true);

  elsif action = 'save_member_eval' then
    select team_no into my_team from eng2112_private.pr_team_members where student_number = me.student_number;
    if my_team is null or not s.member_open
       or (select count(*) from eng2112_private.pr_team_members where team_no = my_team) < 2 then raise exception 'pr:auth'; end if;
    if s.member_deadline is not null and now() > s.member_deadline then raise exception 'pr:closed'; end if;
    if jsonb_typeof(payload->'items') is distinct from 'array' then raise exception 'pr:invalid'; end if;
    if exists (select 1 from jsonb_array_elements(payload->'items') i where length(coalesce(i->>'comment', '')) > 1000) then
      raise exception 'pr:invalid';
    end if;
    -- One score from 1 to 5 for every member of the team, the student included.
    if exists (select 1 from jsonb_array_elements(payload->'items') i where coalesce(i->>'score', '') !~ '^[1-5]$')
       or (select count(*) from jsonb_array_elements(payload->'items')) <> (select count(*) from eng2112_private.pr_team_members where team_no = my_team)
       or exists (select 1 from (select m.student_number, row_number() over (order by m.student_number) as k
                                 from eng2112_private.pr_team_members m where m.team_no = my_team) x
                  where not exists (select 1 from jsonb_array_elements(payload->'items') i where i->>'key' = x.k::text)) then
      raise exception 'pr:member_scores';
    end if;
    insert into eng2112_private.pr_member_evals (rater, ratee, score, comment)
      select me.student_number, x.student_number, (i->>'score')::integer, btrim(coalesce(i->>'comment', ''))
      from jsonb_array_elements(payload->'items') i
      join (select m.student_number, row_number() over (order by m.student_number) as k
            from eng2112_private.pr_team_members m where m.team_no = my_team) x on x.k::text = i->>'key'
    on conflict (rater, ratee) do update set score = excluded.score, comment = excluded.comment, updated_at = now();
    return jsonb_build_object('ok', true);

  elsif action = 'save_final' then
    if not s.final_open or me.role = 'admin' then raise exception 'pr:auth'; end if;
    if s.final_deadline is not null and now() > s.final_deadline then raise exception 'pr:closed'; end if;
    if coalesce(payload->>'team_no', '') !~ '^\d{1,6}$' then raise exception 'pr:invalid'; end if;
    no := (payload->>'team_no')::integer;
    if not exists (select 1 from eng2112_private.pr_final_teams f where f.team_no = no) then raise exception 'pr:invalid'; end if;
    select team_no into my_team from eng2112_private.pr_team_members where student_number = me.student_number;
    if no is not distinct from my_team then raise exception 'pr:auth'; end if;
    if not (select f.open from eng2112_private.pr_final_teams f where f.team_no = no) then raise exception 'pr:team_closed'; end if;
    scores := payload->'scores';
    if scores is null or jsonb_typeof(scores) <> 'array' or jsonb_array_length(scores) <> coalesce(s.final_criteria, s.criteria + 1)
      or exists (select 1 from jsonb_array_elements(scores) e where jsonb_typeof(e) <> 'number' or e::text !~ '^[1-5]$') then
      raise exception 'pr:scores';
    end if;
    insert into eng2112_private.pr_final_reviews (reviewer, team_no, scores) values (me.student_number, no, scores)
    on conflict (reviewer, team_no) do update set scores = excluded.scores, updated_at = now();
    return jsonb_build_object('ok', true);
  end if;

  if me.role <> 'admin' then raise exception 'pr:auth'; end if;

  if action = 'setup' then
    -- Replaces teams and the review assignment. Existing reviews or teammate evaluations
    -- block this unless reset is set.
    if (exists (select 1 from eng2112_private.pr_reviews) or exists (select 1 from eng2112_private.pr_member_evals)
        or exists (select 1 from eng2112_private.pr_final_reviews))
       and not coalesce((payload->>'reset')::boolean, false) then
      raise exception 'pr:has_reviews';
    end if;
    -- Supabase blocks DELETE and UPDATE without WHERE on API requests (pg-safeupdate).
    delete from eng2112_private.pr_rebuttals where true;
    delete from eng2112_private.pr_member_evals where true;
    delete from eng2112_private.pr_final_teams where true;
    delete from eng2112_private.pr_assignments where true;
    delete from eng2112_private.pr_team_members where true;
    delete from eng2112_private.pr_teams where team_no not in (select (t->>'team_no')::integer from jsonb_array_elements(payload->'teams') t);
    insert into eng2112_private.pr_teams (team_no, title)
      select (t->>'team_no')::integer, t->>'title' from jsonb_array_elements(payload->'teams') t
      on conflict (team_no) do update set title = excluded.title;
    insert into eng2112_private.pr_team_members (student_number, team_no, name)
      select m, (t->>'team_no')::integer, nullif(left(btrim(payload->'names'->>m), 100), '') from jsonb_array_elements(payload->'teams') t, jsonb_array_elements_text(t->'members') m;
    insert into eng2112_private.pr_assignments (reviewer, team_no, reviewer_no)
      select x->>'reviewer', (x->>'team_no')::integer, (x->>'reviewer_no')::integer from jsonb_array_elements(payload->'assignments') x;
    if exists (select 1 from eng2112_private.pr_assignments x join eng2112_private.pr_team_members m
               on m.student_number = x.reviewer and m.team_no = x.team_no) then
      raise exception 'pr:self_review';
    end if;
    return jsonb_build_object('teams', (select count(*) from eng2112_private.pr_teams),
      'assignments', (select count(*) from eng2112_private.pr_assignments));

  elsif action = 'materials' then
    for item in select * from jsonb_array_elements(payload->'rows') loop
      if exists (select 1 from (values (item->>'youtube_url'), (item->>'report_url'), (item->>'slides_url'), (item->>'code_url')) v(u)
                 where u is not null and u !~* '^https?://') then
        raise exception 'pr:invalid';
      end if;
      update eng2112_private.pr_teams set youtube_url = item->>'youtube_url', report_url = item->>'report_url', slides_url = item->>'slides_url', code_url = item->>'code_url'
        where team_no = (item->>'team_no')::integer;
    end loop;
    return jsonb_build_object('ok', true);

  elsif action = 'settings' then
    update eng2112_private.pr_settings set
      open = coalesce((payload->>'open')::boolean, false),
      review_deadline = (payload->>'review_deadline')::timestamptz,
      rebuttal_deadline = (payload->>'rebuttal_deadline')::timestamptz,
      released = coalesce((payload->>'released')::boolean, false),
      member_open = coalesce((payload->>'member_open')::boolean, false),
      member_deadline = (payload->>'member_deadline')::timestamptz,
      final_open = coalesce((payload->>'final_open')::boolean, false),
      final_deadline = (payload->>'final_deadline')::timestamptz
      where id;
    return jsonb_build_object('ok', true);

  elsif action = 'team_open' then
    -- Opens or closes one team for review, or every team when "all" is set.
    if (payload->>'open') is null then raise exception 'pr:invalid'; end if;
    update eng2112_private.pr_teams set open = (payload->>'open')::boolean
      where coalesce((payload->>'all')::boolean, false) or team_no::text = payload->>'team_no';
    if not found then raise exception 'pr:invalid'; end if;
    return jsonb_build_object('ok', true);

  elsif action = 'finals' then
    -- Replaces the list of finalists, in presentation order. Scores already given to a team
    -- that leaves the list block this unless reset is set.
    if jsonb_typeof(payload->'teams') is distinct from 'array'
       or exists (select 1 from jsonb_array_elements(payload->'teams') e where jsonb_typeof(e) <> 'number')
       or exists (select 1 from jsonb_array_elements_text(payload->'teams') e
                  where not exists (select 1 from eng2112_private.pr_teams t where t.team_no::text = e))
       or (select count(*) from jsonb_array_elements_text(payload->'teams')) <> (select count(distinct e) from jsonb_array_elements_text(payload->'teams') e) then
      raise exception 'pr:invalid';
    end if;
    if exists (select 1 from eng2112_private.pr_final_reviews r
               where r.team_no::text not in (select e from jsonb_array_elements_text(payload->'teams') e))
       and not coalesce((payload->>'reset')::boolean, false) then
      raise exception 'pr:has_reviews';
    end if;
    delete from eng2112_private.pr_final_teams where team_no::text not in (select e from jsonb_array_elements_text(payload->'teams') e);
    update eng2112_private.pr_final_teams set seq = seq + 100000 where true;
    insert into eng2112_private.pr_final_teams (team_no, seq)
      select e::integer, n::integer from jsonb_array_elements_text(payload->'teams') with ordinality x(e, n)
      on conflict (team_no) do update set seq = excluded.seq;
    if (payload->>'criteria') is not null then
      if exists (select 1 from eng2112_private.pr_final_reviews) and (payload->>'criteria')::integer <> coalesce(s.final_criteria, s.criteria + 1) then
        raise exception 'pr:has_reviews';
      end if;
      update eng2112_private.pr_settings set final_criteria = (payload->>'criteria')::integer where id;
    end if;
    return jsonb_build_object('teams', (select count(*) from eng2112_private.pr_final_teams));

  elsif action = 'final_team_open' then
    if (payload->>'open') is null then raise exception 'pr:invalid'; end if;
    update eng2112_private.pr_final_teams set open = (payload->>'open')::boolean
      where coalesce((payload->>'all')::boolean, false) or team_no::text = payload->>'team_no';
    if not found then raise exception 'pr:invalid'; end if;
    return jsonb_build_object('ok', true);

  elsif action = 'grade' then
    update eng2112_private.pr_reviews set
      invalid = coalesce((payload->>'invalid')::boolean, false),
      invalid_reason = left(coalesce(payload->>'invalid_reason', ''), 1000),
      diligence = (payload->>'diligence')::integer,
      admin_note = left(coalesce(payload->>'admin_note', ''), 2000)
      where assignment_id::text = payload->>'assignment_id';
    if not found then raise exception 'pr:invalid'; end if;
    return jsonb_build_object('ok', true);
  end if;

  raise exception 'pr:invalid';
end $$;

revoke all on function eng2112_private.pr_points(jsonb, boolean) from public, anon, authenticated;
revoke all on function public.eng2112_pr_read() from public, anon;
revoke all on function public.eng2112_pr_action(text, jsonb) from public, anon;
grant execute on function public.eng2112_pr_read() to authenticated;
grant execute on function public.eng2112_pr_action(text, jsonb) to authenticated;
commit;
