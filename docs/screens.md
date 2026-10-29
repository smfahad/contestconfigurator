# Contest screens: analysis and agreed behaviour

The user shared the PRUForce Contest Setup screens on 29 Oct 2026. This file is the spec we build from. It is filled in one screen at a time, after the questions for that screen are answered. Decisions are in `docs/decisions.md` (D-016 onwards).

Status: **Overview**, **Agent Eligibility** and **Metrics Derivation** are analysed. Rewards Qualification is next, then Milestones Display. Content has no screenshots yet. **Nothing is built yet**: wait for the user's go-ahead.

## Shell and navigation (D-021)

- PRUForce look: a red "A" tile and the PRUForce logo top left, global search in the header, a notification bell, and a left icon nav (Home, Goal Setting, Agency Overview, **Contest Setup**). Only Contest Setup works; the other items are placeholders.
- Pages get breadcrumbs (`Contest Setup > New Contest`) and a **Rule Library** button at the top right.
- Dates show as DD/MM/YYYY in forms. The list mock-up shows 2026/01/01; we use DD/MM/YYYY everywhere.

## Contest Setup (list)

- Buttons: **Rule Library**, **+ New Contest**.
- Tabs with counts: **Draft**, **Pending Approval**, **Scheduled**, **Ongoing**, **Ended**.
- Keyword search.
- Columns: Bulletin Number, Contest Title, Start Date, End Date, and a chevron that opens the contest.

### Status flow (D-018)

1. A contest starts as **Draft**.
2. **Submit for approval** checks every step. The contest moves to **Pending Approval**.
3. **Approve**, or **Reject** with a comment, which sends it back to Draft.
4. Once approved, the status follows the dates: before the start date it's **Scheduled**, between the start and end dates it's **Ongoing**, and after the end date it's **Ended**.
5. Approved contests are locked.
6. For now one user can do every step, including approving their own contest. There are no roles yet.

## New Contest wizard

Steps: Overview → Agent Eligibility → Metrics Derivation → Rewards Qualification → Milestones Display → Content.

Footer buttons (D-019):

- **Save & Exit** saves whatever is filled in, even if incomplete, as a Draft.
- **Next** checks the current step's required fields, saves, and moves on.
- **Previous** goes back.
- The step indicator shows completed steps with a tick, and completed steps can be clicked.

## Step 1: Overview

| Field | Type | Rules |
|---|---|---|
| Bulletin Number * | Text | Unique across all contests. Letters, numbers, `-` and `_` (for example 765 or BUL2026A). It's the contest's business key and replaces the current "code" field (D-020). |
| Contest Name * | Text | |
| Contest Start Date * | Date | |
| Contest End Date * | Date | On or after the start date. |
| Visible Until * | Date | How long agents can see the contest in PRUForce. On or after the end date (D-016). |
| Is Submission Period different from Contest Period? * | Yes / No | |
| Submission Start Date * / End Date * | Date | Only shown when the answer is Yes. Must fall inside the contest period (D-017). |

**Submission period (D-017):** this is a separate date window that rules can use. The rule builder gets "is within the submission period" and the anchors "submission start" and "submission end". These compile to `:submission_start_date` and `:submission_end_date`. When the answer is No, they equal the contest dates.

## Step 2: Agent Eligibility

A contest has one or more **Eligible Segments**. Each one can be renamed (pencil), deleted (bin) or collapsed, and **+ New Eligible Segment** adds another.

| Field | Type | Rules |
|---|---|---|
| Agent Segment * | Text | The segment's name, for example "Rookie Agent". It must be unique within the contest. It works like a variable: later steps pick segments by this name (D-022). |
| Agent Level * | Multi-select from the `AGENT_LEVEL` list | Values: UM1, UM2, AM, SAM, Agent, GM. **All** is stored as `ALL` and means every level, including levels added later. Picking a specific level clears All (D-027). |
| As On Date * | Date | The snapshot date: the agent's level and the agent rule are checked as at this date. The rule builder gets an "as on date" anchor (`:as_on_date`) (D-023). |
| Agent Rule | Rule picker (optional) | Lists every published rule. Only Yes / No rules can be selected; the others are greyed out with "Eligibility needs a Yes / No rule". **+ Add Rule** opens the rule builder in a popup, set to a Yes / No flag. The contest stores the pinned rule version (D-024). |
| Import Participant List | CSV upload (optional) | A header row (`AGENT_ID` or `AGENT_CODE`), then one ID per row, up to 10 MB. On upload: show the row count, drop blanks and duplicates, and reject badly formatted IDs with their line numbers. The parsed list and the original file are stored in Postgres (D-025). The mock-up's "PDF, JPG & PNG" hint is a typo for CSV. |

**Who is in a segment (D-022):** an agent's level must be one of the chosen levels, **and** the agent rule must be Y (if a rule is set), **and** the agent must be in the CSV (if one was uploaded).

**Overlap:** an agent can be in several segments of the same contest. Each segment is evaluated on its own.

**Consequence for the pipeline:** the same rule can be used by two segments with different As On Dates. So the agent rule is evaluated per segment with that segment's `:as_on_date`, not once per contest.

## Step 3: Metrics Derivation

A contest has one or more **Metric** cards ("Metric 1", "Metric 2"…). Each can be renamed, deleted or collapsed, and **+ New Metric** adds another.

| Field | Type | Rules |
|---|---|---|
| Base Metrics * | Single select from the `BASE_METRIC` list | Each entry is a **parent + attribute** pair. The label is shown (FYP); the value saved is `PARENT.ATTRIBUTE` (for example `PRODUCTION_FACT.FYP`). The parent can be a fact table or a metric table (D-028). |
| Derived Metrics * | Text | The derived metric's name, for example "Derived TPC (Without Repricing)". It works like a variable: Rewards Qualification picks derived metrics by this name. The app also generates a technical column name from it (`DERIVED_TPC_WITHOUT_REPRICING`) for the pipeline. |
| Derivation Rule * | Rule picker with **+ Add Rule** | Lists rules whose purpose is **Derivation** (D-032). These are template rules with a "Base metric" slot (D-029). |
| Agent Segment * | Multi-select of this contest's segments | The metric is calculated only for agents in at least one of the selected segments. Other agents get no value (D-030). |

**How a metric is calculated (D-029):** the derivation rule is a reusable template: an aggregated metric rule whose value uses a **Base metric** placeholder instead of a fixed column. For example, Production Rule is SUM(if reversal then 0; if single premium then Base metric × 0.06; otherwise Base metric) over rows in the contest period. The contest supplies the actual base metric, so one Production Rule serves FYP, FYC, TPC and others.

**Base metric and rule are independent (D-028):** the contest stores both, and the dropdowns don't filter or check each other. If a rule uses a column that the base metric's parent doesn't have, the data team deals with it. This is a known gap; we may add a compatibility check later.

**Same name on several cards (D-031):** two cards can give the same derived metric name with different rules, for example a different rule for Rookie and Non-Rookie agents. This is only allowed when their segments don't overlap. If an agent is in segments on both cards, the first card's value is used. Rewards sees it as one derived metric.

## Step 4: Rewards Qualification

*To be analysed.*

## Step 5: Milestones Display

*Screenshots to come.*

## Step 6: Content

*Screenshots to come.*

## Lists of values (D-026)

All dropdowns that aren't rules come from one `lov` table: list name, code, label, sort order and an active flag. The values are seeded, and an admin page lets users add, rename, reorder and deactivate them. Contests store the code, so renaming a label never breaks a contest.

Known lists so far:

- `AGENT_LEVEL`: UM1, UM2, AM, SAM, Agent, GM
- `BASE_METRIC`: FYP, FYC, TPC (With Repricing), TPC (Without Repricing), Total Income. These are parent + attribute pairs, so the list needs a parent and an attribute alongside the label (D-028). The PTPC and Case Count entries in the mock-up aren't in the list for now.

More lists will come from later screens, including base metrics, reward type, reward resolution, cap instance, recurrence and total rewards.
