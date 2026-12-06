-- Local stand-in for the parts of a Supabase project the peer review add-on relies on:
-- auth.users, auth.uid(), the two API roles, and the course's roster and profiles tables
-- as the team-building classroom defines them. Used only by the dev server and tests.
create role anon;
create role authenticated;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text unique not null);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create schema {{schema}};
create table {{schema}}.roster (
  student_number text primary key,
  invite_hash text not null default '',
  role text not null default 'student' check (role in ('student','admin')),
  claimed_by uuid unique references auth.users(id),
  created_at timestamptz not null default now()
);
create table {{schema}}.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_id integer not null unique,
  student_number text not null unique references {{schema}}.roster(student_number),
  role text not null check (role in ('student','admin'))
);
