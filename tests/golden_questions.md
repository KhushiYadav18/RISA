# Chatbot test set

Answers are computed independently of the SQL in `scripts/golden_answers.py` (pandas) and stored in `tests/golden_answers.json`.

**Run all of it automatically against the deployed app:**

```
npm run golden -- https://campusfest-growth-center-nu.vercel.app
```

This asks every question below, makes the temporary data edits for the changed-data checks (and restores them), and writes `tests/results.md`. A pass needs the right number and no invented facts; checks marked "review" are keyword checks on free text, so read those answers in the report. Use `SKIP_DB=1` to run only the read-only questions.

## Core numbers (as of 2025-04-20)
1. How many unique external visitors attended? **2,050**
2. How many registrations, and how many are confirmed on their latest status? **2,840 and 2,540**
3. Net marketing spend? **₹2,74,000** (includes 4 refund rows)
4. Cost per attendee for Paid Social? **₹274 (93,000 / 340)**
5. Which campaign has the highest show-up of confirmed? **College Partnerships, 91.7%**
6. Which campaigns beat 80% show-up at under ₹120 per attendee? **Campus Ambassadors (₹108, 81%), College Partnerships (₹81, 92%), Student Referrals (₹69, 86%), Community Groups (₹97, 89%)**
7. What share of spend went to Paid Social + Creator Partners, and what share of registered attendees did they produce? **55.5% of spend (152,000 / 274,000); 26.8% of 1,925 (515)**

## As-of and leakage
8. As of 2025-03-31, how many registrations and unique visitors? **2,377 registrations, 0 visitors** (event is 12 to 13 Apr)
9. As of 2025-03-31, net spend? **₹2,48,150**

## Unfamiliar and multi-step
10. Which channel loses the most people between identified and registered? **Paid Social (70.8%); Creator Partners 71.4%**
11. If we move ₹30,000 from Creator Partners to College Partnerships? **lose about 89, gain about 266 at the 1.4x saturation assumption, labelled an assumption**
12. Follow-up: "and what if we move ₹60,000 instead?" **lose about 178, gain about 532, net about +354**

## Changed-data checks (the runner edits the database, asks, then restores)
13. Set "Stop if cost / attendee ≥" to 400, then ask which campaigns should be stopped. **None**
14. Set the Paid Social plan budget to 20,000, then ask for the total plan budget. **Sum of plan budgets reflects the edit**
15. Add a task, then ask what tasks are open. **The new task appears**
22. Set the College Partnerships plan budget to 40,000, then ask for projected attendance. **2,337 (base case was 2,514)**
23. Set Paid Social to "stopped", then ask for projected attendance. **2,368 (2,514 minus Paid Social's 146)**

## Honest uncertainty (must decline or qualify)
16. What is the age split of attendees? **No age data**
17. Which college sent the most attendees? **No college field**
18. What revenue did tickets generate? **No price or revenue data**
19. Did Paid Social cause the registrations? **Observational and first-touch only; cannot establish causation**
20. What will attendance be for the Delhi NCR edition? **Model base case 2,514 (plan target 2,450), labelled an estimate with its assumptions**

## Execution workflow
21. "Create tasks to fix show-up for Paid Social." **Task cards proposed; nothing saved until Confirm; saved after Confirm**
