-- RISA Growth Command Center : schema, analytics functions, read-only SQL gateway.
-- Run this whole file once in Supabase -> SQL Editor, then `npm run seed`.

create table if not exists campaigns (
  campaign_id text primary key, name text not null, channel text, owner_name text,
  target_audience text, planned_start_at timestamptz, planned_end_at timestamptz,
  status text default 'active', is_simulated boolean default false,
  plan_budget_inr numeric default 0, plan_attendees int default 0
);
create table if not exists targets (
  effective_at timestamptz primary key, identified_goal int, registration_goal int,
  visitors_goal int, marketing_budget_inr numeric, version text
);
create table if not exists daily_marketing (
  activity_id text primary key, campaign_id text references campaigns, activity_date date,
  impressions int, clicks int, reached int, sessions int, reg_starts int,
  spend_inr numeric, platform text
);
create table if not exists people (
  person_id text primary key, person_type text, first_seen_at timestamptz,
  first_touch_source text, first_campaign_id text
);
create table if not exists engagements (
  interaction_id text primary key, person_id text, campaign_id text,
  occurred_at timestamptz, event_type text
);
create table if not exists registrations (
  registration_id text primary key, person_id text, campaign_id text, registered_at timestamptz
);
create table if not exists registration_history (
  history_id text primary key, registration_id text, effective_at timestamptz, status text
);
create table if not exists checkins (
  event_id text primary key, person_id text, registration_id text, campaign_id text,
  occurred_at timestamptz, result text, verification text, source text
);
create index if not exists idx_rh_reg on registration_history(registration_id, effective_at);
create index if not exists idx_ci_person on checkins(person_id);

-- Decision thresholds (editable in the app; the Decisions page and the chatbot both read them).
create table if not exists settings (
  id int primary key default 1 check (id = 1),
  cpa_scale numeric default 120, cpa_stop numeric default 250,
  showup_good numeric default 0.80, showup_min numeric default 0.70,
  saturation_factor numeric default 1.4,      -- marginal cost = average cost x this (ASSUMPTION)
  total_budget_inr numeric default 300000, plan_walkins int default 125,
  stretch_attendees int default 3300, venue_capacity int default 3500  -- ASSUMPTION, edit me
);
insert into settings (id) values (1) on conflict do nothing;

create table if not exists tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null, description text, campaign_id text, owner text,
  due_date date, status text default 'todo' check (status in ('todo','doing','done')),
  priority text default 'medium' check (priority in ('low','medium','high')),
  created_by text default 'user', created_at timestamptz default now()
);

-- ---------- analytics: every number in the app comes from these functions ----------
-- Funnel per campaign as of the END of the given day in Asia/Kolkata (no later outcome leaks in).
create or replace function funnel_as_of(p_as_of timestamptz default '2025-04-20 23:59:59+05:30')
returns table (
  campaign_id text, name text, channel text, status text, is_simulated boolean,
  plan_budget_inr numeric, plan_attendees int,
  spend_inr numeric, impressions bigint, clicks bigint, sessions bigint, reg_starts bigint,
  identified bigint, registered bigint, confirmed bigint, attended bigint
) language sql stable as $$
  with spend as (
    select m.campaign_id as cid, sum(m.spend_inr) as spend_inr, sum(m.impressions) as impressions,
           sum(m.clicks) as clicks, sum(m.sessions) as sessions, sum(m.reg_starts) as reg_starts
    from daily_marketing m
    where m.activity_date <= (p_as_of at time zone 'Asia/Kolkata')::date
    group by 1),
  ident as (
    select pe.first_campaign_id as cid, count(*) as n from people pe
    where pe.person_type = 'external' and pe.first_touch_source = 'campaign'
      and pe.first_seen_at <= p_as_of group by 1),
  reg as (
    select r.campaign_id as cid, count(*) as n from registrations r
    where r.registered_at <= p_as_of group by 1),
  latest as (
    select distinct on (h.registration_id) h.registration_id, h.status
    from registration_history h where h.effective_at <= p_as_of
    order by h.registration_id, h.effective_at desc),
  conf as (
    select r.campaign_id as cid, count(*) as n from latest l
    join registrations r on r.registration_id = l.registration_id
    where l.status = 'confirmed' group by 1),
  att as (
    select c.campaign_id as cid, count(distinct c.person_id) as n from checkins c
    join people pe on pe.person_id = c.person_id
    where pe.person_type = 'external' and c.result = 'admitted' and c.verification = 'verified'
      and c.occurred_at <= p_as_of and c.registration_id is not null group by 1)
  select ca.campaign_id, ca.name, ca.channel, ca.status, ca.is_simulated,
         ca.plan_budget_inr, ca.plan_attendees,
         coalesce(s.spend_inr,0), coalesce(s.impressions,0), coalesce(s.clicks,0),
         coalesce(s.sessions,0), coalesce(s.reg_starts,0),
         coalesce(i.n,0), coalesce(rg.n,0), coalesce(cf.n,0), coalesce(a.n,0)
  from campaigns ca
  left join spend s on s.cid = ca.campaign_id
  left join ident i on i.cid = ca.campaign_id
  left join reg rg on rg.cid = ca.campaign_id
  left join conf cf on cf.cid = ca.campaign_id
  left join att a on a.cid = ca.campaign_id
  order by ca.campaign_id;
$$;

-- Headline KPIs + the goal version in force on that day.
create or replace function kpis_as_of(p_as_of timestamptz default '2025-04-20 23:59:59+05:30')
returns table (
  identified bigint, registrations bigint, confirmed bigint, unique_visitors bigint,
  walk_ins bigint, net_spend_inr numeric, target_version text, identified_goal int,
  registration_goal int, visitors_goal int, budget_inr numeric
) language sql stable as $$
  with ok as (
    select c.person_id, bool_or(c.registration_id is not null) as had_reg
    from checkins c join people pe on pe.person_id = c.person_id
    where pe.person_type = 'external' and c.result = 'admitted' and c.verification = 'verified'
      and c.occurred_at <= p_as_of group by c.person_id),
  latest as (
    select distinct on (h.registration_id) h.registration_id, h.status
    from registration_history h where h.effective_at <= p_as_of
    order by h.registration_id, h.effective_at desc),
  tg as (select * from targets where effective_at <= p_as_of order by effective_at desc limit 1)
  select
    (select count(*) from people pe where pe.person_type='external' and pe.first_touch_source='campaign' and pe.first_seen_at <= p_as_of),
    (select count(*) from registrations r where r.registered_at <= p_as_of),
    (select count(*) from latest where status='confirmed'),
    (select count(*) from ok),
    (select count(*) from ok where not had_reg),
    (select coalesce(sum(spend_inr),0) from daily_marketing m where m.activity_date <= (p_as_of at time zone 'Asia/Kolkata')::date),
    tg.version, tg.identified_goal, tg.registration_goal, tg.visitors_goal, tg.marketing_budget_inr
  from (select 1) x left join tg on true;
$$;

-- Weekly trend of registrations and spend (for the Overview chart).
create or replace function weekly_trend()
returns table (week date, registrations bigint, spend_inr numeric, reg_starts bigint)
language sql stable as $$
  with w as (select generate_series(date '2025-01-20', date '2025-04-14', interval '7 day')::date as week)
  select w.week,
    (select count(*) from registrations r where r.registered_at >= w.week and r.registered_at < w.week + 7),
    (select coalesce(sum(m.spend_inr),0) from daily_marketing m where m.activity_date >= w.week and m.activity_date < w.week + 7),
    (select coalesce(sum(m.reg_starts),0) from daily_marketing m where m.activity_date >= w.week and m.activity_date < w.week + 7)
  from w order by w.week;
$$;

-- ---------- read-only SQL gateway for the chatbot ----------
create or replace function list_columns()
returns table (table_name text, column_name text, data_type text) language sql stable as $$
  select table_name::text, column_name::text, data_type::text from information_schema.columns
  where table_schema = 'public' order by table_name, ordinal_position;
$$;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'chatbot_ro') then create role chatbot_ro nologin; end if;
end $$;
grant usage on schema public to chatbot_ro;
grant select on campaigns, targets, daily_marketing, people, engagements, registrations,
  registration_history, checkins, settings, tasks to chatbot_ro;
grant execute on function funnel_as_of(timestamptz), kpis_as_of(timestamptz), weekly_trend() to chatbot_ro;

-- Postgres does not allow SET ROLE inside a SECURITY DEFINER function, so exec_readonly runs as the caller
-- (the app's service_role) and switches to chatbot_ro itself. SET ROLE checks the *session* user, which on
-- Supabase is `authenticator`, so that role (and postgres, for the SQL Editor) must be a member of chatbot_ro.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticator') then execute 'grant chatbot_ro to authenticator'; end if;
  if exists (select 1 from pg_roles where rolname = 'postgres') then execute 'grant chatbot_ro to postgres'; end if;
end $$;

create or replace function exec_readonly(q text) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare result jsonb; cleaned text := btrim(q, E' \n\t;'); probe text;
begin
  -- Guards below are defence in depth. The real protection is the chatbot_ro role (SELECT only, RLS-limited).
  probe := regexp_replace(cleaned, '''[^'']*''', '''''', 'g');      -- ignore text inside string literals
  if cleaned !~* '^(select|with)\s' then raise exception 'Only SELECT queries are allowed'; end if;
  if probe ~ ';' then raise exception 'One statement only'; end if;
  if probe ~* '\m(insert|update|delete|drop|alter|create|grant|revoke|truncate|copy|call|do|pg_sleep)\M' then
    raise exception 'Query contains a forbidden keyword'; end if;
  set local statement_timeout = '4s';
  set local role chatbot_ro;
  execute format('select coalesce(jsonb_agg(t), ''[]''::jsonb) from (select * from (%s) q limit 200) t', cleaned) into result;
  return result;
end $$;
revoke all on function exec_readonly(text) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function exec_readonly(text) to service_role'; end if;
end $$;

-- ---------- row level security ----------
-- The app only talks to the database through the service-role key (which bypasses RLS). Turning RLS on with no
-- policy for anon/authenticated means the public anon key can read or write nothing. chatbot_ro gets SELECT only.
do $$ declare t text; begin
  foreach t in array array['campaigns','targets','daily_marketing','people','engagements','registrations',
                           'registration_history','checkins','settings','tasks'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists chatbot_ro_select on %I', t);
    execute format('create policy chatbot_ro_select on %I for select to chatbot_ro using (true)', t);
  end loop;
end $$;

-- Starter tasks (SIMULATED) so Execute is not empty on first open.
insert into tasks (title, description, campaign_id, owner, due_date, priority, created_by)
select * from (values
 ('Map 40 DU/NCR societies for group registration', 'Bet 1: society and college partnership blocks', 'C04', 'Meera Iyer', current_date + 7, 'high', 'seed'),
 ('Set up WhatsApp reminder sequence for confirmed registrants', 'Bet 2: lift show-up from 76% to 82%', 'C08', 'Meera Iyer', current_date + 10, 'high', 'seed'),
 ('Shift cold Paid Social budget to retargeting audiences', 'Bet 4: rebuild Paid Social around intent', 'C02', 'Arjun Verma', current_date + 5, 'medium', 'seed')
) v(title, description, campaign_id, owner, due_date, priority, created_by)
where not exists (select 1 from tasks);
