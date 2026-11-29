# CampusFest Growth Center (Delhi NCR edition)

**RISA Growth APM Assignment | Challenge A: Attendee Growth | City: Delhi NCR**
Submitted by: Khushi Yadav (23B0304)

| | |
|---|---|
| Live app | https://campusfest-growth-center-nu.vercel.app |
| Repo | https://github.com/KhushiYadav18/RISA_assessment |

A working analytics dashboard, campaign and task management tool, and an embedded AI growth analyst that reads the live database. Built on the provided Attendee Growth Dataset (fictional CampusFest 2025, 15 Jan to 20 Apr 2025) plus a clearly labelled simulated plan layer for the Delhi NCR edition.

---

## 1. Why Delhi NCR

Delhi NCR has one of the densest clusters of colleges and student societies in India, across Delhi University, other Delhi universities, and the Noida and Gurugram campuses. That favours the channels that were cheapest and most reliable in the 2025 data (college partnerships, student referrals, campus ambassadors, community groups), because one society or one ambassador cell can bring in a whole block of registrations. Metro connectivity across the region also lowers the travel friction that drives no-shows. The 2025 dataset has no city field, so the data cannot prove this; it is a reasoned choice, and the Delhi NCR plan layer is labelled simulated for that reason.

## 2. What the product does

| Area | What you can do |
|---|---|
| **Overview** | Unique visitors vs goal, the people funnel, the full reach-to-attendance funnel (impressions, clicks, landing sessions, registration starts, registrations, confirmed, attended, with step conversion), weekly registrations and spend, and the Delhi NCR projection (base case, plan target, stretch gap, capacity, budget headroom, per-campaign working). A date picker shows any past day "as of" the end of that day (IST), so later outcomes never leak into earlier views. |
| **Campaigns** | Per-campaign spend, funnel, cost per attendee, show-up and projected attendance. Edit plan budget, plan attendees and status, **add a new campaign**, and **log a day of marketing activity and spend**. Every change saves to the database, and the funnel, projection, every page and the Growth Assistant update on the next request. |
| **Diagnose** | Stage conversion per campaign against the portfolio rate across all stages (impressions to clicks, sessions to registration starts, starts to registrations, identified to registered, registered to confirmed, confirmed to attended), with the lowest-converting stage per campaign flagged. |
| **Decisions** | Scale / improve / pause verdicts from editable thresholds, a budget what-if (move money between campaigns), and one-click "Create task". |
| **Execute** | Task board with owner, deadline, priority, campaign link and status. Create, edit, move and delete tasks; saved to the database. Overdue tasks are flagged. |
| **Growth Assistant** | Assistant available on every page. Uses live dashboard data, shows the data checks behind answers, proposes tasks that are saved only after you confirm, and says when the data cannot answer. |

### How the Growth Assistant works

- **Model:** Google Gemini API with function calling, called server-side from `app/api/chat/route.ts`. Models are listed in `GEMINI_MODELS` and tried in order if one is rate-limited or unavailable. Tool results are kept compact so free-tier limits are less likely to be hit.
- **Tools:** `get_schema` (live columns, row counts, metric definitions, fields the data lacks), `get_metric` (funnel KPIs, verdicts and the projection model as of a date), `run_sql` (one SELECT, run as a SELECT-only database role, 4 second timeout, 200 rows), `calculate` (arithmetic), `simulate_budget_change` (what-if on plan budgets or status using the same `project()` model as the Overview, nothing saved), `list_tasks`, `propose_task`.
- **Grounding rule:** the model is instructed never to state a number that did not come from a tool in that turn. Every tool call is shown to the user as a trace.
- **Evidence vs assumption:** answers separate numbers from tools (with the as-of date) from assumptions. Anything in the simulated plan layer is labelled as an assumption.
- **Execution:** `propose_task` returns a card. Nothing is written until the user clicks "Confirm and add".
- **Uncertainty:** if the data cannot answer (age, college, ticket revenue, causation), the chatbot says so and suggests a related question it can answer.
- **Fallback:** if every model is rate-limited or unavailable, the server answers from the rule engine (scale / change / stop verdicts) and labels the answer as such. A misconfigured model name or missing key is reported as an error, not hidden behind the fallback.
- **Answers are never edited after the model writes them.** The chat window only formats headings, bullets and tables, so caveats and "the data cannot answer this" statements always reach the user.
- **Projections:** forecast questions use the same `project()` function as the dashboard, so the chatbot and the Overview always show the same numbers, and the chatbot re-reads them after any data change.

### One complete workflow to try (about 3 minutes)

1. Open **Overview**: 2,050 visitors against a goal of 2,200, base case 2,514.
2. Open the copilot and ask **"Which channel should we cut first, and what should we do with the money?"** It reads the live funnel and names the weakest channel with the evidence and the assumptions.
3. Follow up: **"What if we move ₹30,000 from Creator Partners to College Partnerships?"** It runs the what-if tool and labels the result as an estimate that depends on the saturation assumption.
4. Ask **"What is the age split of our attendees?"** It says the dashboard has no age data and offers a question it can answer.
5. Ask it to **"Create a task to fix show-up for Paid Social."** A task card appears; nothing is saved until you press **Confirm and add**. Open **Execute** to see it, then edit its owner and deadline.
6. On **Campaigns**, lower the Paid Social plan budget (or log extra spend), then ask the copilot for the projected attendance again. The Overview and the answer both change.

## 3. Architecture

Next.js 14 (App Router) on Vercel, Supabase Postgres, Gemini API.

- **One source of truth.** Actuals are computed in SQL (`funnel_as_of`, `kpis_as_of`, `weekly_trend`). The projection is computed in `lib/projection.ts` from those actuals plus the editable plan and settings. The pages and the chatbot call the same functions, so they cannot disagree. Nothing is cached, so an edit shows up everywhere on the next request.
- **Persistent changes.** Campaign edits, thresholds and tasks are stored in Supabase.
- **Safe SQL access for the chatbot.** `exec_readonly` accepts a single SELECT or WITH statement and switches to the `chatbot_ro` role (SELECT only, 4 second timeout) before running it. The keyword filter is only a second line of defence; the role is the real protection. The function runs as the caller, because Postgres does not allow `SET ROLE` inside a `SECURITY DEFINER` function.
- **Row level security.** All tables have RLS on and no policy for the public `anon` / `authenticated` roles, so the project's public anon key can read or write nothing. The app uses the service-role key, which bypasses RLS, only in server code.
- **Keep-alive.** A daily Vercel cron calls `/api/keepalive`, which runs real queries so the free Supabase project does not pause.

```
app/            pages (Overview, Campaigns, Diagnose, Decisions, Execute) and API routes
components/     charts, Copilot, budget reallocator
lib/            metrics, projection model, decision rules, chatbot tools, metric definitions
supabase/       schema.sql (tables, analytics functions, read-only gateway)
scripts/        prepare_data.py (cleaning), seed.mjs (load), golden_answers.py (independent test answers), run_golden.mjs (automated chatbot tests)
data/raw        original Attendee_Dataset.xlsx (kept for chatbot testing)
data/clean      cleaned CSVs + cleaning_report.json
tests/          golden questions, independently computed answers, results.md (latest chatbot test run)
```

## 4. Setup (about 20 minutes, all free tier)

1. **Supabase:** create a free project, open the SQL Editor, paste `supabase/schema.sql` and run it. The file is safe to run again, so re-run it on an existing project to pick up the latest functions and security settings.
2. **Gemini:** create an API key in Google AI Studio.
3. **Environment:** copy `.env.example` to `.env.local` and fill in `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (Project Settings, API) and `GEMINI_API_KEY`. Optionally set `GEMINI_MODELS` (comma-separated, tried in order) and `CRON_SECRET`.
4. **Data:** the cleaned CSVs are already in `data/clean`. To regenerate them: `pip install pandas openpyxl`, then `python scripts/prepare_data.py data/raw/Attendee_Dataset.xlsx`. Then run `npm install` and `npm run seed`.
5. **Run:** `npm run dev` and open http://localhost:3000. The Overview should show **2,050** unique visitors.
6. **Deploy:** push to GitHub, import the repo in Vercel, add the same environment variables, deploy. `vercel.json` registers the daily keep-alive call.

Requires Node 20.6 or later. `.env.local` is git-ignored and secrets are never committed; the Supabase service-role key is used only in server code. Do not share a zip of your working folder, because it contains `.env.local`.

## 5. Data sources and cleaning

Source: `Attendee_Dataset.xlsx` supplied with the assignment. Cleaning is in `scripts/prepare_data.py`; the report is in `data/clean/cleaning_report.json`.

| Issue found | Handling |
|---|---|
| Repeated rows from import retries (2 daily-marketing, 4 registration-history, 20 check-in rows) | Dropped by stable ID |
| Several status versions per registration | Latest version on or before the as-of date is used |
| Check-ins include denied (50), pending or unverified (30) and internal / staff / test people (40) | Kept in the table, excluded by the SQL definition of a visitor |
| Repeat check-ins by one person | Counted once |
| 4 negative spend rows | Kept as refunds; net spend is ₹2,74,000 |
| 125 walk-ins with no registration or campaign | Counted in unique visitors, in no campaign |
| Goals changed on 15 Mar 2025 (launch plan to revised plan) | The target version in force on the as-of date is used |

**Baseline (verified independently in pandas and used as the SQL test):**

| Metric | Value |
|---|---|
| Unique external visitors | 2,050 (1,925 registered + 125 walk-ins) |
| Registrations | 2,840 |
| Confirmed (latest status) | 2,540 |
| Identified external people (campaign first touch) | 3,500 |
| Show-up of confirmed | 76% |
| Net spend | ₹2,74,000 |
| Revised goals | 2,200 visitors, 3,200 registrations, 3,600 identified, ₹3,00,000 budget |

## 6. Assumptions: sourced vs simulated

| Item | Type |
|---|---|
| All 2025 actuals, goals and targets | **Sourced** (provided dataset) |
| Plan budget and plan attendees per campaign for the Delhi NCR edition | **Simulated** (`plan_budget_inr`, `plan_attendees`) |
| Two new campaigns: Confirmed Attendee Follow-up (C08, ₹15,000, 150 attendees) and Partner Benefit Campaign (C09, ₹10,000, 80 attendees) | **Planning assumption** (`is_simulated = true`) |
| Saturation factor 1.4x on channels receiving extra budget | **Assumption** (editable on Decisions) |
| Treating 2025 results as the baseline for the Delhi NCR edition | **Assumption** (the dataset has no city field) |
| Venue capacity 3,500; stretch target 3,300; planned walk-ins 125 | **Assumption** (editable) |
| Decision thresholds: scale at cost per attendee ≤ ₹120, stop at ≥ ₹250, good show-up ≥ 80%, floor 70% | **Assumption**, anchored on the 2025 channel spread (editable) |
| External market research | **None used in the app.** No external audience, college-count or market-size figure feeds the dashboard or the projection. Any such figure on the strategy slides is labelled there with its source |

## 7. Calculations

**Per-channel 2025 results** (cost per attendee = net spend / attended; show-up = attended / confirmed):

| Channel | Spend | Attended | Cost per attendee | Show-up |
|---|---|---|---|---|
| Campus Ambassadors | ₹42,000 | 390 | ₹108 | 81% |
| Paid Social | ₹93,000 | 340 | ₹274 | 59% |
| Creator Partners | ₹59,000 | 175 | ₹337 | 60% |
| College Partnerships | ₹31,000 | 385 | ₹81 | 92% |
| Student Referrals | ₹19,000 | 275 | ₹69 | 86% |
| Organic Search | ₹14,000 | 195 | ₹72 | 74% |
| Community Groups | ₹16,000 | 165 | ₹97 | 89% |

Paid Social and Creator Partners took ₹1,52,000 of spend (55.5%) and produced 515 attendees (26.8% of 1,925 registered attendees). Cost per attendee excludes ambassador and referral labour or rewards, which are not in the data, so it is a lower bound.

**Budget what-if formula (Decisions page):**

- Attendees lost = amount moved / average cost per attendee of the source channel
- Attendees gained = amount moved / (average cost per attendee of the destination x saturation factor 1.4)

Worked examples (Creator Partners, ₹337 per attendee, to College Partnerships, ₹81 per attendee): moving ₹30,000 loses about 89 attendees and gains about 266 (net +177); moving ₹60,000 loses about 178 and gains about 532 (net +354). These are estimates that rest on the saturation assumption.

**Projection model (Overview, `lib/projection.ts`):**

For each campaign with 2025 actuals, average cost c = 2025 spend / 2025 attended and marginal cost m = c x saturation factor (1.4).

- If the plan budget B is above 2025 spend: projected = 2025 attended + (B − 2025 spend) / m
- If B is at or below 2025 spend: projected = B / c (cuts lose attendees at average cost, which is conservative because the weakest spend is probably cut first)
- Campaigns with no 2025 actuals (the two simulated ones) use their plan-attendee input
- Paused or stopped campaigns project zero
- Base case = sum of campaigns + 125 planned walk-ins, compared with the assumed venue capacity of 3,500

Properties checked: setting every plan budget equal to 2025 spend returns the 2025 attended numbers exactly, and the model matches an independent pandas implementation (`scripts/golden_answers.py`).

**Result with the default plan:**

| Campaign | 2025 spend | Plan budget | 2025 attended | Projected | Change |
|---|---|---|---|---|---|
| Campus Ambassadors | ₹42,000 | ₹60,000 | 390 | 509 | +119 |
| Paid Social | ₹93,000 | ₹40,000 | 340 | 146 | −194 |
| Creator Partners | ₹59,000 | ₹25,000 | 175 | 74 | −101 |
| College Partnerships | ₹31,000 | ₹60,000 | 385 | 642 | +257 |
| Student Referrals | ₹19,000 | ₹30,000 | 275 | 389 | +114 |
| Organic Search | ₹14,000 | ₹15,000 | 195 | 205 | +10 |
| Community Groups | ₹16,000 | ₹20,000 | 165 | 194 | +29 |
| Confirmed Attendee Follow-up (plan assumption) | none | ₹15,000 | none | 150 | +150 |
| Partner Benefit Campaign (plan assumption) | none | ₹10,000 | none | 80 | +80 |
| Walk-ins (assumption) | | | 125 | 125 | 0 |
| **Total** | **₹2,74,000** | **₹2,75,000** | **2,050** | **2,514** | **+464** |

- **Baseline** 2,050 → **base case 2,514** (+23%), with a plan budget of ₹2,75,000 against the ₹3,00,000 budget, leaving ₹25,000 unallocated.
- The **plan target** (the sum of the plan-attendee inputs) is 2,450, so the model sits 64 above it.
- **Stretch target** 3,300 is 786 beyond the base case. Reaching it would need at least about ₹76,000 more spend even at the cheapest channel's marginal cost (Student Referrals, ₹97), and the real cost is higher as channels saturate. The levers for the gap are on slides 1 and 2.
- 3,300 is inside the assumed venue capacity of 3,500.
- The two simulated campaigns contribute 230 of the 464 uplift on assumption alone, so the base case without them is 2,284 (+11%).

## 8. Prioritization framework

**Framework: ICE** (Impact × Confidence × Ease, each scored 1 to 10, then multiplied). I chose it because the brief gives limited time, budget and evidence, and ICE ranks ideas fast while forcing me to state how sure I am.

| Score | What it measures | Anchor |
|---|---|---|
| **Impact** | Expected extra attendees versus the 2025 baseline | Taken from the projection model (`lib/projection.ts`), so it matches the Overview page. 9 means about +250 or more, 4 means about +80 |
| **Confidence** | How much 2025 evidence supports the number | 8 to 9 means the channel has 2025 actuals and the plan stays close to them. 5 or below means the contribution rests on a plan assumption (`is_simulated = true`) or has no 2025 actuals |
| **Ease** | Effort, cost and dependencies | 9 means one owner, a small budget and no dependencies. 5 means a rebuild or a hard dependency |

Scores are my judgement and can be edited. Only Impact is computed. Confidence is deliberately lowered for any idea that has no 2025 actuals, so a plan assumption cannot outrank an idea backed by data.

### Ranked ideas

| Rank | Idea | Extra attendees | Budget | Timing | I | C | E | ICE |
|---|---|---|---|---|---|---|---|---|
| 1 | Society and college partnership blocks (College Partnerships, C04) | +257 | ₹60K (2025: ₹31K) | Wk 1–10 | 9 | 9 | 7 | **567** |
| 2 | Ambassador and referral engine (C01 + C05) | +233 | ₹90K (2025: ₹61K) | Wk 2–12 | 8 | 8 | 6 | **384** |
| 3 | WhatsApp reminders for confirmed registrants (C08, show-up 76% to 82%) | +150 | ₹15K | Wk 6–12 | 7 | 5 | 9 | **315** |
| 4 | Cut cold Paid Social and Creator spend, keep a retargeting test (C02 + C03) | −295 (frees ₹87K) | ₹65K (2025: ₹152K) | Wk 1–4 test | 6 | 5 | 5 | **150** |
| 5 | Partner-funded perk for registering (C09) | +80 | ₹10K | Wk 4–8 | 4 | 3 | 6 | **72** |

### How each contribution is derived

- **Idea 1:** 2025 attended 385 at ₹81 per attendee. Extra ₹29K bought at ₹81 × 1.4 saturation gives 385 + 29,000 / 113 = 642, so **+257**.
- **Idea 2:** C01 gives +119 (390 to 509) and C05 gives +114 (275 to 389), so **+233**. Same formula, extra ₹18K and ₹11K.
- **Idea 3:** In 2025, 2,540 registrations were confirmed but only 1,925 attended, so 615 confirmed people (24%) did not show. Lifting show-up from 76% to 82% is 6 points × 2,540 = 152, rounded to **+150**. The 82% target is an assumption, set just above the Campus Ambassadors rate (81%) and below the best channels (86% to 92%). It is not a 2025 result.
- **Idea 4:** Cutting C02 from ₹93K to ₹40K loses 194 attendees and cutting C03 from ₹59K to ₹25K loses 101, so **−295**. The model removes attendees at average cost, which is conservative because the weakest spend would probably be cut first.
- **Idea 5:** **+80** is a plan input with no 2025 actuals. Treat it as unproven.

**Reconciliation to the model:** 257 + 233 + 150 − 295 + 80 = 425. The two small channels add the rest (Organic Search +10, Community Groups +29 = 39). Total **+464**, which is the base case of 2,514 against the 2,050 baseline.

### Decisions

**Double down: ideas 1, 2 and 3** (₹1,65,000, 60% of the ₹2,75,000 plan). Ideas 1 and 2 run on the cheapest 2025 channels (₹69 to ₹108 per attendee, 81% to 92% show-up). Idea 3 is cheap and easy, but its ranking is lower than in a first-pass scoring because it has no 2025 lift to point to, only the size of the no-show pool.

**Deprioritize: idea 5.** It is small and unproven, so it only gets ₹10K and a go or no-go check at week 8.

**Idea 4 is a funding decision, not a growth bet.** The cut itself is backed by strong 2025 evidence (Paid Social ₹274 per attendee at 59% show-up, Creator Partners ₹337 at 60%). What is unproven is the retargeting test, so only the ₹40K Paid Social remainder is exposed to that risk. Its ICE score is lower because Impact here means budget freed (₹87K), not attendees gained.

**Reject:** scaling Creator Partners and broad cold Paid Social.

### Constraints, dependencies and overlap

- **Budget:** plan spend is ₹2,75,000 against the ₹3,00,000 budget (₹25,000 unallocated). The ₹87K freed by idea 4 pays for the ₹88K of increases in ideas 1, 2, 3 and 5 and the small channels, so the plan is close to budget-neutral against 2025 spend of ₹2,74,000.
- **Capacity:** the 2,514 base case is inside the assumed venue capacity of 3,500, and so is the 3,300 stretch target.
- **Overlap between ideas 1 and 2:** both reach the same student networks, which is why extra spend is modelled at 1.4× average cost instead of average cost.
- **Idea 3 depends on ideas 1 and 2** for the confirmed registrants it messages. The +150 is calculated on the 2025 confirmed base (2,540) and not on the larger confirmed base the other ideas would create, so it is conservative on volume. It may also overlap slightly with channel show-up rates already inside each channel's average cost.
- **Idea 4 must happen first.** Without those cuts there is no money for ideas 1, 2 and 3.

### How sensitive the ranking is to the saturation assumption

| Saturation factor | Base case | Idea 1 | Idea 2 | Idea 3 |
|---|---|---|---|---|
| 1.0× | 2,726 | +360 | +326 | +150 |
| **1.4× (used)** | **2,514** | **+257** | **+233** | **+150** |
| 2.0× | 2,357 | +180 | +164 | +150 |
| 2.5× | 2,283 | +144 | +131 | +150 |

Ideas 1 and 2 stay ahead of idea 3 up to about 2.0×. Beyond that, idea 3 overtakes idea 2 on contribution, which is why it is the first idea to fund fully if the 1.4× assumption proves too optimistic. The base case stays above the 2025 baseline of 2,050 even at 2.5×. The saturation factor is editable on the Decisions page and the Growth Assistant re-reads it.

### Caveats

- The +150 (idea 3) and +80 (idea 5) are plan assumptions. Without the two simulated campaigns (C08 and C09, 230 attendees) the base case is 2,284 (+11%).
- The 3,300 stretch target is 786 above the base case. Even at the cheapest channel's marginal cost it needs at least about ₹76,000 of extra spend, against ₹25,000 unallocated, so the stretch depends on the other levers on slides 1 and 2 and not on this budget alone.
- Attribution is first-touch and observational, so channel gaps are leads to test, not proof of cause.

**Seeded in the Execute board:** society and college blocks, the WhatsApp reminder sequence, and the Paid Social retargeting rebuild.

## 9. Testing

**Database tests.** `python scripts/test_sql.py` (needs `pip install pgserver psycopg2-binary pandas`) starts a local Postgres, applies `schema.sql` twice, loads the cleaned CSVs and checks 20 things: headline numbers and every campaign row against the pandas answers, the 31 March view for leakage, and the chatbot's SQL gateway (SELECTs work; writes, file reads, system catalogs and slow queries are rejected; the public `anon` role can neither call it nor read the tables).

**Chatbot tests.** `tests/golden_questions.md` lists 23 questions with expected answers computed independently in pandas (`scripts/golden_answers.py`, output in `tests/golden_answers.json`). They cover core numbers, as-of dates (no leakage), unfamiliar multi-step what-ifs and follow-ups, changed-data checks, honest-uncertainty questions, the task confirmation workflow, and projection changes after edits.

`npm run golden -- <app url>` runs all of them against the deployed app, makes the temporary data edits for the changed-data checks (and restores them), and writes `tests/results.md`. Keyword checks on free text are marked "review" in the report, and the answer excerpts are included so they can be read.

`tests/results.md` lists the expected answer for every numeric golden question, re-verified directly from the raw xlsx in pandas. Running `npm run golden -- <app url>` fills in the chatbot result for each question and overwrites that file. Questions 13 to 19 and 21 test behaviour (changed settings, task confirmation, declining unanswerable questions) and can only be checked on the live app.

## 10. Tools used

| Tool | Use | Plan |
|---|---|---|
| Next.js, React, Tailwind CSS, Recharts | Web app and charts | Open source |
| Supabase (Postgres) | Persistent data and analytics functions | Free |
| Google Gemini API (Google AI Studio) | Chatbot with function calling | Free tier |
| Vercel | Hosting and daily keep-alive cron | Free (Hobby) |
| pandas, openpyxl | Data cleaning and independent verification | Open source |
| pgserver (embedded PostgreSQL) | Runs `scripts/test_sql.py` locally, no account needed | Open source |

**What I reused, modified and verified:** the SQL analytics functions, decision rules, projection model and chatbot tool layer are in this repository (`supabase/schema.sql`, `lib/`). The baseline numbers, per-campaign results, as-of views and the projection were re-computed independently in pandas from the raw xlsx and match the app. The chatbot is tested with the golden question set in `tests/`.

## 11. Known limitations

- Attribution is first-touch and observational. Campaign gaps are leads to test, not proof of cause.
- Spend omits ambassador and referral labour or rewards. The data has no demographics, college, ticket price or revenue, so the chatbot declines those questions.
- Only CampusFest 2025 has actuals, and it has no city field. Using it as the Delhi NCR baseline is an assumption. The plan layer, the two new campaigns, the saturation factor, venue capacity and the stretch target are simulated.
- The projection assumes one flat saturation factor (1.4x) for extra spend rather than a diminishing-returns curve, so large increases are likely to be over-estimated. Budget cuts are modelled at average cost, which is conservative.
- Impressions, clicks, sessions and registration starts are campaign-reported activity counts, not de-duplicated people, so the top of the reach funnel is indicative.
- No login: anyone with the link can edit data, and edits persist. Acceptable for a demo; add Supabase Auth before real use.
- The chatbot depends on a free-tier LLM and can be rate-limited. It then tries the next model in `GEMINI_MODELS`, and finally answers from the rule engine and says so.
- Logging activity is limited to dates inside the 2025 season (15 Jan to 20 Apr), because every view is "as of" a date in that range.