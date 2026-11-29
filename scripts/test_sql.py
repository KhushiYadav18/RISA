"""Tests supabase/schema.sql against the independent pandas answers, with no Supabase account needed.

    pip install pgserver psycopg2-binary pandas
    python scripts/test_sql.py

It starts a throw-away local Postgres, creates Supabase-style roles (anon, authenticated, service_role,
authenticator), applies schema.sql twice (it must be re-runnable), loads data/clean/*.csv and checks:
  1. headline numbers and every campaign row equal tests/golden_answers.json (computed in pandas);
  2. the as-of view as of 2025-03-31 leaks no later outcome;
  3. the chatbot's run_sql gateway (exec_readonly) answers SELECTs but rejects writes, file reads, slow queries,
     and is not callable or readable by the public anon role.
"""
import csv, json, sys, tempfile
import pgserver, psycopg2

G = json.load(open("tests/golden_answers.json"))
db = pgserver.get_server(tempfile.mkdtemp(), cleanup_mode="delete")
su = psycopg2.connect(db.get_uri()); su.autocommit = True; c = su.cursor()
c.execute("""do $$ declare r text; begin
  foreach r in array array['anon','authenticated','service_role','authenticator'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I %s', r, case when r='authenticator' then 'login noinherit' when r='service_role' then 'nologin bypassrls' else 'nologin' end); end if;
  end loop;
  grant anon, authenticated, service_role to authenticator;
end $$;""")
sql = open("supabase/schema.sql").read()
c.execute(sql); c.execute(sql)                       # twice: must be idempotent
c.execute("grant usage on schema public to anon, authenticated, service_role; grant all on all tables in schema public to service_role; grant select on all tables in schema public to anon")
c.execute("truncate campaigns cascade")
for t in ["campaigns", "targets", "daily_marketing", "people", "engagements", "registrations", "registration_history", "checkins"]:
    with open(f"data/clean/{t}.csv") as f:
        rdr = csv.DictReader(f); cols = rdr.fieldnames
        rows = [[(None if v == "" else v) for v in r.values()] for r in rdr]
    c.executemany(f"insert into {t} ({','.join(cols)}) values ({','.join(['%s'] * len(cols))}) on conflict do nothing", rows)

fails = []
def check(name, got, want):
    ok = got == want; print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  got {got!r} want {want!r}"))
    if not ok: fails.append(name)

A = G["as_of_2025-04-20"]
c.execute("select unique_visitors, registrations, confirmed, net_spend_inr from kpis_as_of()")
v, r, cf, sp = c.fetchone()
check("headline numbers", (v, r, cf, int(sp)), (A["unique_visitors"], A["registrations"], A["confirmed"], A["net_spend"]))
c.execute("select campaign_id, spend_inr, identified, registered, confirmed, attended from funnel_as_of()")
sql_rows = {x[0]: tuple(int(y) for y in x[1:]) for x in c.fetchall()}
for g in A["by_campaign"]:
    check(f"funnel {g['index']}", sql_rows[g["index"]], tuple(int(g[k]) for k in ["spend", "identified", "registered", "confirmed", "attended"]))
M = G["as_of_2025-03-31"]
c.execute("select unique_visitors, registrations, confirmed, net_spend_inr from kpis_as_of('2025-03-31T23:59:59+05:30')")
v, r, cf, sp = c.fetchone()
check("as-of 2025-03-31 (no leakage)", (v, r, cf, int(sp)), (M["unique_visitors"], M["registrations"], M["confirmed"], M["net_spend"]))

def gateway(role, q):
    con = psycopg2.connect(f"{db.get_uri().split('?')[0].replace('postgres:@', 'authenticator:@')}?host={db.get_uri().split('host=')[1]}")
    cur = con.cursor()
    try:
        cur.execute(f"set local role {role}"); cur.execute("select exec_readonly(%s)", (q,)); return cur.fetchone()[0]
    except Exception as e: return "ERR: " + str(e).splitlines()[0]
    finally: con.rollback(); con.close()
S = "service_role"
check("run_sql answers a SELECT", gateway(S, "select count(*) as n from people")[0]["n"], 3685)
check("run_sql can call the analytics functions", len(gateway(S, "select * from funnel_as_of() limit 3")), 3)
check("run_sql allows the word 'create' inside a string", isinstance(gateway(S, "select * from tasks where title like '%create%'"), list), True)
for name, q in [("DELETE", "delete from tasks"), ("two statements", "select 1; delete from tasks"), ("writable CTE", "with x as (delete from tasks returning *) select * from x"),
                ("file read", "select pg_read_file('/etc/passwd')"), ("system catalog", "select * from pg_authid"), ("sleep", "select pg_sleep(6)")]:
    check(f"run_sql rejects {name}", str(gateway(S, q)).startswith("ERR"), True)
check("anon cannot call run_sql", str(gateway("anon", "select 1")).startswith("ERR"), True)
con = psycopg2.connect(f"postgresql://authenticator:@/postgres?host={db.get_uri().split('host=')[1]}"); cur = con.cursor()
cur.execute("set local role anon"); cur.execute("select count(*) from people"); check("anon sees no table rows (RLS)", cur.fetchone()[0], 0)
print("\nALL PASSED" if not fails else f"\n{len(fails)} FAILED: {fails}"); sys.exit(1 if fails else 0)
