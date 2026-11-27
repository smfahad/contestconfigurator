# Contest screens: analysis and agreed behaviour

The user shared the PRUForce Contest Setup screens on 29 Oct 2026. This file is the spec we build from. It is filled in one screen at a time, after the questions for that screen are answered. Decisions are in `docs/decisions.md` (D-016 onwards).

Status: all six steps are analysed and **built** (29 Oct 2026). The wizard is `apps/web/src/wizard/`, and the shared model and validation are in `packages/contest`. Content has no screenshots yet. **Nothing is built yet**: wait for the user's go-ahead.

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

This step has three sections.

### 4.1 Reward Qualifications (Common): gates (D-034)

These are rows. **+ New Qualifications** adds a row and the bin icon deletes one.

| Field | Type | Rules |
|---|---|---|
| Agent Segment * | Multi-select of segments | Which agents the gate applies to. |
| Criteria Name * | Text | For example "Minimum TPC". |
| Milestone Rule * | Rule picker with **+ Add Rule** | A Yes / No rule whose purpose is Milestone. |

Before an agent can reach **any** milestone, every common qualification that covers one of their segments must be Y.

### 4.2 Reward Definition: milestones and routes (D-033)

A contest can have **several Reward Definition blocks** (D-038), for example one for MDRT tiers and one for a separate incentive. Each block holds milestones and their routes. Rewards are one list for the whole contest, after every block (D-062).

```
Reward Definition                          "+ New Reward Definition"
└── Milestone (MDRT, COT, TOT…)            "+ New Milestone"
    └── Route 1, Route 2…                  "+ New Alternate Route": other ways to reach the same milestone
Reward 1, Reward 2…                        "+ New Reward": one list, shared by every Reward Definition (D-062)
```

**Milestone and route fields**

| Field | Belongs to | Type | Rules |
|---|---|---|---|
| Priority * | Milestone | Number | 1 is the top tier. It decides "highest tier" and the order in which milestones are checked. Unique within the block. |
| Milestone Name * | Milestone | Text | MDRT, COT, TOT… Unique within the block. |
| Award/Segment * | Route | Multi-select of segments | The route only applies to agents in these segments. For example, MDRT can have a Rookie route with a lower value and a Non-Rookie route with a higher value (D-039). |
| Derived Metric Name * | Route | Multi-select of this contest's derived metrics, with Select All | If several are picked, they're **added together** and the total is checked (D-035). |
| Milestone Value * | Route | Number | For example 398,400. |
| Milestone Rule * | Route | Rule picker with **+ Add Rule** | A **template** Milestone rule with placeholders for **Derived metric** and **Milestone value**, for example "Derived metric ≥ Milestone value". The route plugs in its metric total and value, so one rule serves MDRT, COT and TOT (D-034). |

An agent reaches a milestone when they pass the common gates **and** at least one route applies to their segment and its rule is Y.

### 4.3 Reward (D-062)

Rewards are one list for the whole contest, shared by every Reward Definition block. Each reward says who earns it with a milestone, a reward rule or both (D-064).

**Reward fields**

| Field | Type | Rules |
|---|---|---|
| Milestone | Dropdown of the contest's milestones | Optional. The reward is earned by reaching this milestone. With Highest Tier Wins, only when it's the agent's highest milestone in its Reward Definition (D-064). |
| Reward Type * | `REWARD_TYPE` list | Only "Digital Recognition" is known so far. The full list is to come. |
| Reward Object/Value * | Text | For example "MDRT Status Level". |
| Reward Resolution * | `REWARD_RESOLUTION` list | See the draft meanings below. |
| Reward Cap Value * | Whole number ≥ 1 | |
| Reward Cap Instance * | `REWARD_CAP_INSTANCE` list | |
| Recurrence * | `RECURRENCE` list | |
| Reward Rule | Rule picker with **+ Add Rule** | A Yes / No rule with purpose Reward. Required when no milestone is picked; otherwise an optional extra condition (D-064). |

### 4.4 Reward Qualifications (Consolidated)

| Field | Type | Rules |
|---|---|---|
| Total Rewards * | `TOTAL_REWARDS` list | How rewards from all Reward Definition blocks combine for one agent. |

### Reward options: draft meanings for review (D-040)

All of these are stored as list codes. **The pipeline applies them; the app only stores them** and shows the help text (D-040). These meanings are Claude's drafts from the option names. **Please correct them.**

| List | Option | Draft meaning |
|---|---|---|
| Reward Resolution | Add All Rewards | The agent gets the rewards of every milestone they reach. |
| | Highest Reward Wins | Of the rewards the agent earns, only the one with the highest value is given. |
| | Highest Tier Wins | Only the rewards of the top-priority milestone the agent reaches are given. |
| | First Qualified Route | The first route (in order) the agent qualifies through counts; later routes are ignored. |
| | Best Route | Of the routes the agent qualifies through, the one giving the best result counts. |
| | No Value Display | The reward is given, but no value is shown to the agent. |
| Reward Cap Instance | Per Policy | The cap applies to each policy separately. |
| | Per Participant | The cap applies to each agent. |
| | Per Route | The cap applies to each qualifying route. |
| | Per Award | The cap applies to each reward. |
| | Per Contest | The cap applies across the whole contest, for all agents together. |
| | Total | The cap applies to the overall total. *How this differs from Per Contest still needs confirming.* |
| Recurrence | Once | Given at most once in the contest. |
| | Multiple | Can be earned more than once, up to the cap. |
| | Every Month / Quarter / Year | Checked and given once each period. |
| | Every Active Agent | Given to every active agent who qualifies. *Needs confirming.* |
| Total Rewards | Highest (applicable) | Only the highest applicable reward across blocks is given or shown. |
| | Aggregate (applicable) | All applicable rewards are added together. |
| | No Value Display | No total is shown. |

## Step 5: Preview Milestones Display (D-041)

This is a **read-only preview** of what an agent will see in PRUForce. It is built automatically from the earlier steps, with no inputs. To change what it shows, go back to the earlier steps. Values are placeholders; real values come from the pipeline later.

At the top, a **"Preview as"** dropdown lists the contest's segments. The preview shows only what an agent in the chosen segment would see.

| Section | Content |
|---|---|
| Current Achievement | Each derived metric for the segment (Contest Metrics), with the Value shown as "Placeholder Value". |
| Qualification Requirements | First the common gates (Criteria Name), then every route, each with ✓ / ✗ indicators. |
| Current Eligible Reward | "Not Qualified / " followed by the milestone names in priority order, for example "Not Qualified / MDRT / COT / TOT". |
| Next Target Milestone | "Placeholder Value". |

**Route labels are generated** (D-042): the milestone name, then the derived metric names without "Derived", then "Route". For example "MDRT FYP Route". Summed metrics give "MDRT FYP + FYC Route". If two routes of the same milestone use the same metrics but different segments, the segment is added in brackets.

## Step 6: Content

| Field | Type | Rules |
|---|---|---|
| Upload Contest Logo | File, optional | JPG or PNG, up to 5 MB. |
| Upload Brochure | File, optional | PDF, JPG or PNG, up to 10 MB. |
| Note(s) | Text area, optional | Up to 200 characters, with a counter. |

The footer's last button is **Create** instead of Next (D-043):

1. It checks every step.
2. If anything is missing, it jumps to the first step with errors.
3. Otherwise the contest is submitted: Draft becomes Pending Approval, and the user returns to Contest Setup on the Pending Approval tab.

**Files** (logo, brochure and participant CSVs) are stored in Postgres in a `contest_file` table (bytes, name, type, size). Access goes through a small storage interface, so moving to S3 or Azure Blob later is a single change (D-044).

**Approving:** opening a contest from the Pending Approval tab shows the wizard read-only, with **Approve** and **Reject** (with a comment) in the footer. Any user can do this for now (D-018).

## Lists of values (D-026)

All dropdowns that aren't rules come from one `lov` table: list name, code, label, sort order and an active flag. The values are seeded, and an admin page lets users add, rename, reorder and deactivate them. Contests store the code, so renaming a label never breaks a contest.

Known lists so far:

- `AGENT_LEVEL`: UM1, UM2, AM, SAM, Agent, GM
- `BASE_METRIC`: FYP, FYC, TPC (With Repricing), TPC (Without Repricing), Total Income. These are parent + attribute pairs, so the list needs a parent and an attribute alongside the label (D-028). The PTPC and Case Count entries in the mock-up aren't in the list for now.

- `REWARD_TYPE`: Digital Recognition, … (full list to come)
- `REWARD_RESOLUTION`: Add All Rewards, Highest Reward Wins, Highest Tier Wins, First Qualified Route, Best Route, No Value Display
- `REWARD_CAP_INSTANCE`: Per Policy, Per Participant, Per Route, Per Award, Per Contest, Total
- `RECURRENCE`: Once, Multiple, Every Month, Every Quarter, Every Year, Every Active Agent
- `TOTAL_REWARDS`: Highest (applicable), Aggregate (applicable), No Value Display

## Rule builder changes these screens need

All of these are built (D-047, D-048).

- **Purpose** on every rule: Eligibility, Derivation, Milestone or Reward (D-032).
- **New date anchors:** submission period, "is within the submission period", and as on date (D-017, D-023).
- **Placeholders** that the contest fills in:
  - **Base metric**, for Derivation rules (D-029).
  - **Derived metric** and **Milestone value**, for Milestone template rules (D-034).
- Compiled code takes these as parameters, and the pipeline evaluates each use with its own values.
