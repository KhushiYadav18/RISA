// Plain-language metric definitions the chatbot receives with get_schema().
// They describe how numbers are computed; they are not answers.
export const DEFINITIONS = {
  unique_visitors: "Distinct people with person_type='external' who have at least one check-in with result='admitted' and verification='verified' on or before the as-of date. Repeat check-ins count once.",
  attended: "Unique visitors who held a registration (registration_id not null). Walk-ins (no registration, no campaign) are counted in unique_visitors but not in any campaign's attended.",
  identified: "External people whose first touch was a campaign (first_touch_source='campaign'), counted by first_campaign_id.",
  registered: "Rows in registrations, counted by campaign.",
  confirmed: "Registrations whose latest registration_history status on the as-of date is 'confirmed'. Later status changes are ignored for earlier dates.",
  cpa: "Cost per attendee = net marketing spend (refund rows with negative spend included) / attended.",
  showup: "attended / confirmed.",
  as_of: "A date means the end of that day in Asia/Kolkata. Targets use the latest target version effective on or before it.",
  attribution: "First-touch and observational. A campaign association is not proof the campaign caused the visit.",
  projection: "Delhi NCR attendance projection from lib/projection.ts, a model and not data. Per campaign with 2025 actuals: average cost = 2025 spend / 2025 attended; if plan budget exceeds 2025 spend, projected = 2025 attended + extra budget / (average cost x saturation_factor); if plan budget is lower, projected = plan budget / average cost. Campaigns with no actuals use plan_attendees (assumption). Paused or stopped campaigns project 0. Base case = sum + planned walk-ins. plan_target is the sum of the editable plan_attendees inputs + walk-ins.",
  simulated_layer: "Rows with is_simulated=true and all plan_budget_inr / plan_attendees values are assumptions for the Delhi NCR edition, not sourced facts. Actuals come from CampusFest 2025 data.",
};

// Things the source data does not contain. The model must say so instead of guessing.
export const KNOWN_GAPS = [
  "No demographics: age, gender, college/institution, city or year of study.",
  "No ticket price or revenue per attendee.",
  "No ambassador/referral labour or reward cost (spend covers marketing_spend_inr only).",
  "No per-campaign budget in the source data (only total marketing budget in targets); plan budgets are simulated.",
  "No data for any event other than CampusFest 2025.",
];

