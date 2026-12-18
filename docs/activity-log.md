# Activity log

One entry per session, newest first.

---

## 18 Dec 2026: A third schema for contests for both

**Asked:** why contests for both were kept in PAMB's schema. The user preferred a schema each for PAMB, PBTB and both, so everything is apart and the tables don't change; no shared bulletin register ("if PBTB wants the same bulletin number for their contest, let it be"); each market lists only the businesses it has; the name PAMB-PBTB; and the live site updated so they can show the developers.

**Done (D-089):**
- `pamb_pbtb` is a business in Malaysia's settings, with no agent filter and the label Both. The scope column, the "Who is this contest for?" question, the Both view and the shared register are gone (migration 008). Bulletin numbers are unique within a business.
- `npm run db:move-common` moves COMMON contests to the business for both, with copies of their rules (every version, and every rule they read), the catalogue, lists and files. The Malaysia seed uses the same function. It leaves 008 to the new build, so the old build keeps working until the switch.
- Tested on a fresh backup of live (`live-before-pamb-pbtb-schema-2026-12-18.sql`): every export matched the old code's apart from the business, the scope and one comment; PAMB's rules, catalogue and lists and all of PBTB were unchanged; fresh seeds for one business, two and Malaysia; API checks including 600 mixed requests; and the pages in the browser.
- Live has a ninth contest since 16 Dec: a blank Draft with no name or bulletin number. It wasn't marked for both, so it stays in PAMB.

- **Live (`ff77812`):** backed up, moved the 4 contests on live, pushed to `main`. The site was unavailable for about 6 seconds. A restored copy of live afterwards matched the rehearsal row for row, and all 9 contests, 255 PAMB rules and 114 Both rules open. The local `contest_pamb_pbtb` database was moved the same way (backup in `ContestConfigurator-backups/`).

- **Documents:** diagrams 08 to 11 and the developers' brief now show three schemas, Both as a business of its own, and no shared register. The brief's suggested order moves the contests for both, turns the agent filter on and shows the switch in one release (step 6).

**Next:** open question 32 for the data team (bulletin numbers per business); the user checks the live pages before the demo.

---

## 16 Dec 2026: PAMB and PBTB contests (design only)

**Asked:** how to handle contests that are common to PAMB and PBTB, PAMB only or PBTB only, with PBTB's configurator data in a `pbtb` PostgreSQL schema and PAMB's and common contests' in a `pamb` schema.

**Done:** Claude first took "schema" to mean Databricks, and the user corrected it. Claude proposed contests per schema with one shared rule library, and the user chose separate libraries. Checked that no API query names a schema, so the SQL can stay as it is. Recorded the design as D-076. Nothing is built.

Then the user said not to build it here: production is a separate, modular codebase, and the developers need a design direction. Wrote `docs/handover/PAMB and PBTB design direction.docx` (four pages, one draw.io diagram) and recorded D-077.

Later the same day the user asked to try it in the proof of concept. Backed up `main` as `backup/main-2026-12-16` and built it on the `pamb-pbtb` branch with its own local database (D-078).

- **Checked:** type-check and 54 tests pass. 28 checks through the API on keeping the two apart pass, including 400 mixed requests at once and the same bulletin number saved in both at the same moment. The split was tested on a throwaway database built by `main`: row counts matched. The main screens were checked in the browser.
- **Mistake, with no effect:** one preview started the user's main folder instead of the branch, which uses the live database. It was stopped within a minute. The log shows only reads, and the live data's last change is still 10 Dec 2026.

After trying it, the user asked for the app to open in PAMB, with no choose-a-business page, and for the switch to sit by the Contest Setup heading (D-079). Done and checked in the browser, including at phone width. The Rule Library, rule, Catalogue and Lists of values pages then got a PAMB or PBTB tag by the heading, because the user couldn't tell whose rule library it was. "Common" became "PAMB and PBTB", and every contest now says who it's for (D-080). Then the switch became PAMB, PBTB or Both, and the list's For column was removed (D-082). The developers' brief and its diagram were updated to match (D-083). Then, at the user's request, the live database was split and the branch merged into `main` (D-084). Every live row matched before and after, and all 8 contests and 255 rules open. The user then asked for one diagram each for front-end and back-end developers: `docs/diagrams/architecture/09-front-end-business.drawio` and `10-back-end-business.drawio`.

Then the user remembered that the same code has to run for PLUK (one business) and PLAI (two), each with its own deployment and database. The businesses moved out of the code into settings files in `markets/` (D-085), on the branch only.

- **Checked:** type-check and 60 tests pass. One build ran as three markets, with one business, two businesses and Malaysia, each on its own local database: routes, scope, bulletin numbers and the pipeline script were right, and the screens showed the switch only where there is something to choose. Malaysia's pipeline scripts are the same as before except for three reworded comments. The app refuses to start, or wipe a database, with another market's settings. Splitting an old database was tested again on the backup.
- **Documents:** diagrams 09 and 10 were redrawn, `11-one-codebase-many-markets.drawio` was added, and the developers' brief has a section on markets.

Before that was merged, the user suggested putting the business in the query string instead of the path, so the routes stay fixed (D-086). Built on the branch.

- **Checked:** type-check and 60 tests pass, and one build ran as three markets again. Each business's lists load; calls with a missing, unknown or repeated business are refused and save nothing; 400 mixed requests at once didn't cross over; contests, files and catalogue tables stay in their own business. In the browser, every link on the main pages kept the business, and addresses without one went to the home page.
- **Documents:** diagrams 09, 10 and 11 and the developers' brief were updated.

The user then approved the merge, and `main` went to `6e96f4d` (D-085 and D-086 together).

- **Before:** a new backup, `live-before-query-string-2026-12-16.sql`, was restored to a local database, and the new code opened and exported all 8 contests there. "Who is this contest for?" has now been answered on all 8 live contests, and 765 is back in Draft.
- **After:** the live site ran the new version within a minute of the push, with a few seconds of errors. Migration 007 is in both schemas, and every row count and checksum matches the one taken before.
- **Not checked:** the live pages themselves, because the site asks for its password.

The user then asked for the business to be a variable in the path, as the contest id is, read as `request.business` (D-087). Built on the branch, then merged into `main` with the user's approval. There is no migration. A backup was taken first: `live-before-business-in-path-2026-12-16.sql`.

- **Checked:** type-check and 60 tests pass, and one build ran as three markets. Every list loads for each business; a missing or unknown business is refused and saves nothing; 400 mixed requests at once didn't cross over; contests, files and catalogue tables stay in their own business. In the browser, every link on the main pages kept the business, reload and back worked, and an unknown business went to the home page.
- **Documents:** diagrams 09, 10 and 11 and the developers' brief were updated.

After that merge, the user asked for the business to come after `contests`, because production depends on addresses starting with `/contests` (D-088). Built on the branch, then merged into `main` with the user's approval. There is no migration. A backup was taken first: `live-before-business-after-contests-2026-12-16.sql`.

- **Checked:** type-check and 60 tests pass, and one build ran as three markets. 24 API checks pass, including an ID with no business being refused for opening, saving, submitting and deleting. In the browser, links, a new contest, Save & Exit, reload and back kept the business in the right place, and older addresses went to the home page.
- **Documents:** diagrams 09, 10 and 11 and the developers' brief were updated.

**Next:** the user finds out PLAI's and PLUK's details (open question 31). The developers report on the production code (the brief's step 1), and the contest team, data team and client answer open question 30.

---

## 9 to 14 Dec 2026: How the solution works, SITTest and the architecture guide

**Asked:** how the compiler picks each table's key column; to add a rule "SITTest" from pasted SQL; how the Rule Designer gets its columns and segments; how a rule reading another rule's output works and how its JSON is produced; how a custom field endpoint should include rule outputs. Then an architecture Word document for developers, with draw.io diagrams, committed under `docs/`.

**Done:**
- Explained that every table is keyed on `AGENT_CODE` in the compiler, with no per-table key setting (open question 16).
- Published **SITTest** on the live site as RUL-445 v1 (output `DERIVEDFYP`, purpose Derivation), an aggregated metric on `AGENT_PRODUCTION_CONTEST`, through the app's own save and publish routes. The user chose that table over adding `agent_production_contest_personal`. It groups by `AGENT_CODE`, but that table's key is `AGENT_ID`, so it won't run in Databricks until question 16 is settled.
- Explained the Rule Designer's fields (`/api/engine-context` and `Scope`), why segments never reach it, and how `depends_on` pins another rule's version (example: RUL-276 reading RUL-271).
- Wrote `docs/architecture.docx`: the pieces, data model, rule kinds and lifecycle, where compiling happens, the Rule Designer's fields, rules reading rules, the contest wizard and approval, the Databricks hand-off, keys, the API, running and hosting, and how to make common changes. Seven draw.io diagrams in `docs/diagrams/architecture/`, each with an embedded PNG. Checked every page rendered in Word.

**Next:** the user shares the guide with the developers. Question 16 (key column per table) decides whether SITTest and other `AGENT_ID` tables need a code change.

---

## 4 Dec 2026: Top 5 MDRT Builder

**Asked:** the team asked whether Top Achievers' Top 5 MDRT Builder can use the MDRT contest's result when both run at the same time, and if so, the effort and the effect on other contests. Then the user asked for a diagram, and to build it.

**Done:**
- Answered: it needs configuration only, no code change. Top Achievers reads the 2027 MDRT Series' Rule 18 directly, so it doesn't wait for the MDRT run. This was proved first by compiling Rule 16 against main.
- Showed two inline diagrams: the flow, and what the change touches.
- Built Rules 16, 34 and 39, plus a winner rule, a Reward Definition and two cards, in `top-achievers-2026.ts` (D-075). `rankAmong` takes an optional tie-break. The seed loads the MDRT Series before Top Achievers.
- Reset a throwaway local database: all contests loaded, the tests pass (16 and 36), Top Achievers submits, and its script builds in the MDRT rules. Dry-ran then applied to production: four new rules, v11 of the Reward rule, and the contest updated as a Draft. Checked the live export.

**Next:** the business confirms the readings in open question 29 (registered member, unit or group, the leader's minimum TPC, the tie-break) and the dates (question 18).

---

## 28 Nov 2026 (night): Story review before the business demo

**Asked:** a presentation on how segments and repeat rewards are handled (PWP 2027 on the Rewards Qualification screenshot), then one more check that all six stories are covered before the team shows the business.

**Done:**
- A 9-slide deck, saved in the main checkout as `docs/presentations/Rewards Qualification - segments and rewards.pptx` (not committed).
- Production check (read-only): all seven contests pass the submit checks, pin current and unarchived rule versions, have no placeholder or incomplete SQL, and their contest scripts generate with no "to check" notes. Every story rule is used by its contest. The new contests and a ranking rule open in the app.
- Two independent reviews of the stories against the loaders. Their findings, checked against the story text, are open questions 27 (app gaps) and 28 (readings to confirm).

- **Fixed (the user said "Yes, fix them"):** D-072 to D-074. A new `MDRT_2027` contest; Active and PAMB checks in Top Achievers, RAAP and Presidents' Club; Presidents' Club Rules 4, 13 (PAMB first-year IPR) and 14 with a Direct Unit Leader segment; the contest script's result lists every rule's answer; each story contest loads on its own. Rehearsed on a fresh local copy of production (a second run changes nothing), and checked: all eight contests pass the submit checks, pin current versions, have no placeholders and give scripts with no warnings; about 27,000 story checks across the six contests (eight generated agencies plus PWP's and PRUMDA's hand cases), none wrong; every contest's script runs end to end. Production was backed up with pg_dump (`scratchpad/backup-before-d072-2026-11-28.sql`), because the Neon project is at its branch limit.

**Next:** the user takes question 28 to the business and questions 16 and 20 to the data team. The rule library still has about 13 test rules from 19 and 20 Nov (four never published), and MDRT_01 runs 5 Nov to 5 Nov.

---

## 28 Nov 2026 (evening): Ranking and Team total rule types

**Asked:** build the remaining three stories (Presidents' Club, Top Achievers, RAAP). The user chose "Add ranking, then build" after a subagent mapped every rule (34 rank, 12 add up a team or count recruits, about 78 fit already).

**Done:**
- D-068: two new rule types, Ranking (place among candidates, up to two tie-breaks, optionally per region) and Team total (sum or count over a leader's team). Engine, compilers, plain-English text, combined code, the contest script (imports `Window` only when needed), the API, migration 005 and the builder panels.
- Checked: 7 new engine tests (50 in all pass), the generated SQL and PySpark ran in DuckDB and sqlframe with the expected places and totals, and the builder was used in the browser to build and publish a ranking on a local copy. PWP and PRUMDA load unchanged.

- The user chose "List of categories won" for the ranking contests' Reward rule. D-069: two functions, Text if Yes and Join non-empty, and 2026 Top Achievers loaded (60 `TA26_` rules, 12 categories, Draft). Checked on two generated agencies against an independent reading of the story: 7,700 checks, none wrong. Found that "Smaller of" skips an empty TPC part B (open question 26).

- D-070: 2026 RAAP loaded (44 `RAAP26_` rules, seven categories ranked within regions, Draft). Checked on a generated agency: 2,400 checks, none wrong.

- D-071: 2027 Presidents' Club loaded (59 `PC27_` rules, 11 categories, PAMB and PBTB figures apart, Draft). Top Achievers and RAAP switched to PAMB unit and group IPR. Checked on three generated agencies: about 11,750 checks, none wrong; Top Achievers and RAAP re-checked.

**Next:** the open questions on data and dates (18, 20, 21, 25, 26). All six stories are built.

---

## 28 Nov 2026 (later): PRUMDA 2027 loaded from its user story

**Asked:** evaluate the rest of the user stories and add those contests (the user confirmed "contests"). For 2027 MDRT Series, the user chose "Use 765 as it is".

**Done:**
- Read the five remaining stories. ARVIJ-221 matches 765's 18 rules apart from the rookie window (open question 25). PRUMDA fits with metric store columns. Presidents' Club, Top Achievers and RAAP need rankings and recruit counts.
- D-067: PRUMDA_2027 (Draft) with 17 `PRUMDA_` rules, two segments, four metric cards, four milestones with direct unit and group routes, and one reward (the final recognition). Four columns added to METRIC_STORE.
- The PWP loader's shared parts moved to `apps/api/src/scripts/contests/loader.ts`; PWP and PRUMDA are definitions on it. The seed loads both and rebuilds the combined code.
- Rehearsed on a copy of production (PWP kept all 17 rules, PRUMDA passed the submit checks), ran the PRUMDA script on 15 test leaders and the Reward rule's stored SQL on its own (all right both ways), then loaded it into production after a Neon snapshot.

**Next:** how to handle rankings and recruit counts for the last three stories (open question 21), PRUMDA's metric store columns (20), dates (18) and the 2027 rookie window (25).

---

## 28 Nov 2026: templates removed from the rule builder

**Asked:** "Yes, remove them": take the Base metric, Derived metric and Milestone value placeholders out of the rule builder, archive the template rules, and move MDRT_01's metric cards to complete rules.

**Done:**
- D-066: the rule engine no longer offers or compiles placeholders, for any purpose, and a rule that uses one isn't valid. Purpose help text, the sample rules and the seed no longer mention templates (the unused Highest MDRT Milestone reward rule went from the seed too).
- Pipeline script: rule functions take only the As On Date; cards and routes call their complete rule. A contest still pinning a template version gets a "to check" note. Tests updated (the test contest now uses complete tier rules) and a test added that a new rule can't use a placeholder.
- Production (Neon snapshot `backup-before-d066-2026-11-28` first): MDRT_01's four cards moved from Production Rule v1 to DERIVED_FYP, DERIVED_FYC, DERIVED_TPC_WITH_REPRICING and DERIVED_TPC_WITHOUT_REPRICING, the same as 765. Production Rule (RUL-019) and Milestone Threshold Rule (RUL-020) archived.
- Rehearsed on a fresh copy of production first: the PWP loader kept all 17 rules unchanged, all three contests validate, no contest pins a template version, each contest's script has no gaps, and the PWP script ran on the 16 test agents (all right). The builder shows no placeholders for Derivation or Milestone rules.

- Then, on request: MDRT_01's two COT routes moved from MDRT_FYP_RULE and MDRT_FYC_RULE to COT_FYP_RULE (DERIVED_FYP ≥ 1,195,200) and COT_FYC_RULE (DERIVED_FYC ≥ 398,400). MDRT_01 still has 0 issues. The user then asked for the COT route values to match: they're now 1,195,200 (FYP) and 398,400 (FYC), up from 434,333 and 343,434. The MDRT route values now match their rules too: 398,400 (FYP) and 132,800 (FYC), from 390,002 and 390,922.

**Next:** open question 24 (what the Base Metric, Derived Metric Name and Milestone Value fields are for now) and 23 (contest dates in rule SQL).

---

## 27 Nov 2026 (evening): one reward per contest, and every rule complete

**Asked:** why the Milestone Threshold Rule's SQL has `{derived_metric}`: every rule should be complete, so its SQL can be run as it is and give Y or N. And there should be one reward, not four: several reward definitions with priority, but one reward, with no "+ New Reward" (as in the screenshot). Re-check the stories and fix it.

**Done:**
- D-065: `config.reward` is one object, the Rewards step shows one Reward card, and the Milestone dropdown (D-064) is gone. Reward rules can give text (the agent's reward) or Yes / No; the PySpark script writes `ELIGIBLE_REWARD`.
- PWP: the story's complete tier rules (Rules 7 to 10) are back on the routes, and Rule 11 (highest level) is the Reward rule. The loader unarchives rules it needs again and republishes rules that read older versions.
- 765 MDRT 2026: routes use the nine complete MDRT/COT/TOT rules, Derived FYP uses DERIVED_FYP_RULE, and the reward rule is MDRT_HIGHEST_MILESTONE_RULE (now a Reward rule). MDRT_01 gets the same reward rule. The seed matches.
- Rehearsed on a fresh copy of production: all three contests validate, 765 and PWP use no placeholder rules, the PWP script ran end to end on 16 test agents (all right), and the tier and reward rules' stored SQL ran directly in DuckDB (all right).

**Next:** open questions 22 (remove templates from the builder?) and 23 (contest dates in rule SQL).

---

## 27 Nov 2026 (later): rewards pick a milestone, and PWP trimmed from 21 rules to 12

**Asked:** the user hasn't read the six stories: consult the advisor and find the best way, make the rules user friendly (no clutter), and say whether anything code-side (operators and so on) was added. Then "Yes, go ahead" with the recommendation.

**Done:**
- A subagent summarised all six stories. No reward is given per tier reached: three stories reward the highest tier, three reward ranked candidates. Rankings (34 rules) and team roll-ups (37) can't be expressed yet (open question 21). The client says TPC, IPR and case count come from the metric store (open question 20).
- Code check: nothing changed in the rule engine, builder or migrations this session. The code changes were D-062 and the loader.
- D-064: a reward can pick the milestone that earns it; Highest Tier Wins gives only the top one, and the reward rule is optional. Older contests keep each reward's original milestone.
- PWP: the tiers use the shared Milestone Threshold Rule, the rewards pick their tiers, 9 rules are archived and the IPR rule (v2) no longer repeats a check. 12 PWP rules remain; 6 of them are helper totals until the metric store is confirmed.
- The loader now republishes only rules whose SQL or text changed. The first rehearsal caught it republishing everything (the comparison left out the rule number); fixed.
- Rehearsed on a fresh copy of production: dry run, apply, rerun with no change, submit validation, wizard, and the PySpark script run end to end in sqlframe on 16 test agents (all right).

- Applied to production after a snapshot (`backup-before-d064-2026-11-27`, expires 27 Dec 2026), once Render ran `ed48c05`.
- At the user's request, cleared the "Highest MDRT Milestone" reward rule on the rewards of 765 (three) and MDRT_01 (two): with their milestones back, it stopped the TOT and COT rewards ever being earned. Each reward is now earned by its milestone. 765 stays Pending Approval; the change was made directly, as if it had been sent back, fixed and resubmitted. MDRT_01's MDRT reward keeps Highest Reward Wins, which the pipeline applies.

**Next:** the data team on open questions 16 and 20; then 2027 MDRT Series, which needs no new code.

---

## 27 Nov 2026: rewards as one list, and the PWP 2027 contest from its user story

**Asked:** on the Rewards Qualification screen, rewards shouldn't belong to each milestone; there is one Reward section across all Reward Definitions (screenshot). Then build one of the six contests in `docs/contests-user-stories` end to end, with its rules named for the contest, and commit, push and deploy.

**Done:**
- Exported the production database to a SQL file for another PostgreSQL (`db-export/`, git-ignored), checked by importing into PostgreSQL 16 and comparing every table.
- Asked one question: rewards per Reward Definition or one list for the contest. The user chose one list for the contest (D-062). `config.rewards` replaces each milestone's `rewards`; the reward rule alone decides who earns it. Older contests move when read, ids kept; checked read-only on all 22 production contests. The wizard, the export, the PySpark script, the seed and the docs follow. Pushed `main` (1345762).
- Chose PWP 2027 (ARVIJ-225) and built it as a loader (D-063): catalogue additions, 21 `PWP_` rules and the contest, all steps valid. Tested on a local copy of production (dry run, apply, run again with no change, submit validation, wizard, preview and PySpark export) and in DuckDB against the story's signed-off IPR scenarios, the TPC cap and the tier ladder.

- Pushed `main` (1c6d33f) and loaded PWP into production after a Neon snapshot branch (`backup-before-pwp-2026-11-27`, expires 27 Dec 2026). Production check: no validation issues, 13 rule uses pinned, 21 `PWP_` versions with combined code.
- At the user's request, deleted the 20 test contests in production. Kept 765 (MDRT 2026), MDRT_01 and PWP_2027. Rules, catalogue, lists of values and uploaded files were left as they were. The snapshot branch still holds the deleted contests.
- The Render demo now asks for a password, so `DEMO_PASSWORD` has been set since D-053.

**Next:** the other five stories. Open questions 17 and 18 (PWP rookies and dates) and 19 (rewards can't use the contest's own milestones). MDRT 2026 and MDRT_01 have rewards that relied on "milestone reached"; their reward rules need checking.

---

## 19 Nov 2026 (later): DERIVED_MDRT_FYP as written, with "% of" and formula conditions

**Asked:** where 199,200 came from. The formula must read as written, with percentages ("100% of ytd_fyp_combined", "10% of fyp_ytd_group_insurance") and values mapped to columns, not worked-out numbers. Publish it to production.

**Done:**
- 199,200 was 398,400 × 50%, worked out because a condition could only compare against one number. The user chose to keep their numbers as typed, with the amounts coming from columns.
- The engine gained `PERCENT_OF` ("10% of X", `value * percent / 100`) and `compare` conditions, a formula on each side (D-061). The builder has a "Formula ≥ formula" palette item, and `docs/rule-definition.md` is updated. Added 3 tests (43 in total).
- Tested on PGlite: the publish script, the builder showing the formula, the editor round trip (identical apart from key order), and dropping the new palette item.
- Pushed `main` (71dfbb4). The health check now reports `RENDER_GIT_COMMIT`, which confirmed Render was live before anything was published.
- In production: published TOTAL_YTD_FYP_COMBINED, TOTAL_FYP_YTD_GROUP_INSURANCE, TOTAL_YTD_FYP_SP and TOTAL_YTD_FYP_UNIT_TRUST (plain column totals over the contest period). DERIVED_MDRT_FYP v2 now holds the whole formula. Archived RUL-30 and RUL-31.
- DuckDB, on the stored combined SQL: v2 matches v1 in the four earlier cases. With an empty group-insurance value on one row, v2 gives 211,000 where v1 dropped the row and gave 61,000.

**Next:** the AGENT_ID join key (open question 16) still stops this table's SQL running in Databricks. Separately, a definition read back from Postgres has its keys reordered, which changes its hash, so republishing an unchanged rule may make a new version. That was true before this session.

---

## 19 Nov 2026: DERIVED_MDRT_FYP added to the rule library

**Asked:** add the DERIVED_MDRT_FYP formula to the rule library: if YTD FYP combined + group insurance × 10% + single premium × 6% is at least 398,400 × 50%, and unit trust × 6% is at least 0, add unit trust × 6%.

**Done:** the user's unpublished RUL-29 (MDRT_FYP → DERIVED_MDRT_FYP) was filled in, using the production catalogue's AGENT_PRODUCTION_CONTEST columns. The IF tests the agent's total, and a condition's left side has to be one column, so the formula became three rules:
- RUL-30 DERIVED_MDRT_FYP_BASE, an aggregate: YTD_FYP_COMBINED + FYP_YTD_GROUP_INSURANCE × 0.1 + YTD_FYP_SP × 0.06.
- RUL-31 DERIVED_MDRT_FYP_UNIT_TRUST, an aggregate: YTD_FYP_UNIT_TRUST × 0.06.
- RUL-29, a calculated rule: if base ≥ 199,200 and unit trust ≥ 0, base + unit trust; otherwise base.

Details:
- Both aggregates add up each agent's rows in the contest period, following the catalogue's grain ("One row per policy event").
- YTD_FYP_SP, FYP_YTD_GROUP_INSURANCE and YTD_FYP_UNIT_TRUST were changed from STRING to NUMBER in the catalogue.
- Each rule was compiled against production before it was published. All three were published through the API, with combined code stored.
- RUL-29's stored combined SQL gave the expected results in DuckDB in four cases: above the threshold, below it, empty unit trust, and no rows.

Assumptions:
- The pasted THEN branch was missing a `+`.
- `fyp_ytd_unit_trust` is YTD_FYP_UNIT_TRUST.
- An empty part leaves that row out of the sum.

**Found:**
- AGENT_PRODUCTION_CONTEST, AGENT_DIM and AGENT_PRODUCTION_CONTEST_OLD are keyed on AGENT_ID. The engine always joins and groups on AGENT_CODE, so their generated SQL and PySpark won't run in Databricks as they are.
- The two AGENT-role tables also join into every rule's combined `agents` step.
- AGENT_PRODUCTION_CONTEST_OLD (labelled "DO NOT USE IT PLEASE") has many rows per agent, so it would also multiply rows.

This is open question 16.

**Next:** fix the join key (a key column per catalogue table, and a check that agent tables have one row per agent), if the user agrees.

---

## 18 Nov 2026: rule changes reach the rules that read them

**Asked:** deploy to Render, and bring the production Postgres up to date with the new queries and PySpark. Also make sure that changing a rule updates every rule that depends on it.

**Found:** every stored version matched a fresh compile, and nothing was pinned to an old version. What was missing: the combined code was never stored, and republishing a rule didn't update the rules that read it (D-012).

**Done:**
- The user chose automatic republishing, with draft contests moving to the new versions (D-060).
- Publishing now updates every dependent rule in stage order, moves draft contests, and stores `combined_sql` and `combined_pyspark` (migration 004).
- Added `npm run db:refresh`, which is a dry run by default.
- Catalogue changes rebuild the stored combined code.
- The publish message lists what was updated.
- Tested on a PGlite copy of the example data: 26 checks covering a chain, a diamond, a draft, an archived reader, an approved contest and the unchanged case. Also tested the refresh dry run and real run, and the message in the browser.
- The local server is stopped while working, because it runs migrations against Neon on every restart.
- The advisor review found that a rule that couldn't be updated would be reported on every later publish. It's now reported only when it reads something that changed. That took the linkage test to 27 checks.

**Production:**
- Snapshot branch `backup-before-d060-2026-11-18` on Neon, which expires 18 Dec 2026.
- `db:refresh` dry run, then `--apply`: 0 rules updated, 0 contests moved, combined code stored for all 26 versions.
- Read-only checks afterwards: 0 versions with empty combined code, 0 old pins, and 26/26 stored versions still matching a fresh compile.
- Pushed `main` (aea0a80) for Render. The dashboard isn't signed in, so the deploy couldn't be confirmed there.

**Next:** the user checks the demo. Draft contests also move when a rule is published by hand; the user can ask to limit that to automatic versions. Nothing has been run on Databricks.

---

## 18 Nov 2026: PySpark pipeline export

**Asked:** change the Pipeline export from XML (it was JSON) to PySpark code with all nested rules included, with the advisor's help. The user chose a script that works out the contest's results, and to add an agent level column to the catalogue.

**Done:**
- Added `contestPy` (`packages/contest/src/pipeline.ts`) and `GET /api/contests/:id/export.py` (D-058). The popup now has PySpark and JSON tabs and a Download .py link.
- Added `AGENT_LEVEL` to the catalogue (D-059), with migration 003. The local server runs migrations on start against Neon, so the live catalogue got the column straight away, before deploy.
- All 17 existing contests' scripts are valid Python.
- A test contest, built to hit the edge cases, ran on test data with sqlframe on DuckDB. It matched hand-worked results for 5 agents and 15 columns. That run showed `fillna(False)` doesn't fill true/false columns in sqlframe, so segment flags now use `coalesce`. Two deliberate mistakes were caught: card order and the wrong As On Date.
- Fixed the popup's tab row, which was squashed.
- Added 6 tests (39 in total).
- Added open question 15 (As On Date outside segments).

**Next:** an advisor review, then commit and ask before pushing. Nothing has been run on Databricks.

---

## 18 Nov 2026 (later): testing combined rules with a complex nested set

**Asked:** one more round of testing with very complex, nested rules, reviewed with the advisor, fixing anything found.

**Done:** built a 13-version rule set with the real rule engine:
- a five-level chain with a diamond, and an aggregate read at two levels
- CASE inside CASE, and NONE inside ALL inside ANY
- the contest period, submission period, WITHIN, as-on date, division by zero and a template slot
- one rule read at two versions

It ran on edge-case test data four ways, compared per agent:
- the combined SQL, through sqlglot into DuckDB
- the pipeline's stage-by-stage `compiled_sql`
- the combined PySpark, through sqlframe on DuckDB
- values worked out by hand

All 10 rules agreed, and the PySpark stopped as designed on the version clash. Mutation runs confirmed the harness catches wrong values. The first version clash wasn't caught, because the test data couldn't tell the versions apart, so the data was changed until it did. No engine bugs were found. The harness needed shims for `try_divide`, and for sqlframe's `to_date` and `add_months` inside `between`. The set is now `packages/rule-engine/test/combined-complex.test.ts` (5 tests, 33 in total). Nothing was written to Neon. The harness lives in the session scratchpad, not the repo.

**Next:** nothing has been run on Databricks itself. DuckDB and sqlframe are stand-ins for Spark.

---

## 18 Nov 2026: rules that run on their own

**Asked:** when a rule reads other rules, its SQL should include their queries, so it can be picked up and run without chasing dependencies. Then the same for the PySpark and JSON, and whether the format runs in Databricks. Build it, run it locally for testing, and deploy only when told.

**Done:** added `combinedSql`, `combinedPy` and `combinedJson` (`packages/rule-engine/src/combined.ts`) and `POST /api/rule-versions/closure`. The Spark SQL, PySpark and Stored JSON tabs, and each version's SQL, show the rule with every rule it reads built in, with a switch to "This rule only" (D-057). A Databricks check found that rules reading no other rules still pointed at `contest_agent_table`, which only exists in the pipeline. They now read the agent tables too, and the agent step lists its columns. Checked with sqlglot (Databricks dialect): all 25 example rules parse and every column resolves, except the two template slots, and all 25 PySpark scripts are valid Python. A review (with the advisor) found two more issues, now fixed. PySpark gave silently wrong results when a rule is read at two versions, so it now stops with an error. An aggregate's PySpark tab still showed the snippet that can't run on its own, so it now shows a full script. 11 new engine tests, 28 in total. The build passes. Checked in the browser: an aggregate, a flag that reads no rules, and FINAL_MILESTONE. Built on `main`. After the advisor approved it, it was pushed to `main` for Render, as the user had asked.

**Next:** the user checks it on the Render demo, since the demo's password stops Claude from checking it there. Nothing has been run on Databricks yet.

---

## 6 Nov 2026: developer's drag-and-drop builder on a branch

**Asked:** put the developer's changes (sent as `contestconfigurator-main.zip`) on a new `dragdrop` branch and deploy it to Render for the team to try.

**Done:** made `dragdrop` from `main` and took the developer's code: their drag-and-drop rule builder (`Palette.tsx`, `dnd.ts`, `Builder.tsx`, `RuleEditor.tsx`, styles), `OP_SYMBOL` in the rule engine registry, their D-055, and an in-memory mock database (`npm run db:mock`, PGlite on port 5434). The zip was made from an older copy, so `main`'s newer `CLAUDE.md`, `docs/data-model.md`, `docs/activity-log.md` and `docs/data-model.docx` were kept rather than reverted. Typecheck, tests (5 + 13) and the build pass, and the app ran through `deploy/server.mjs`.

**Then:** the user asked to swap instead of adding a Render service. The old `main` is now the `v1` branch, and this work moved to `main`, which the existing Render service deploys (D-056).

**Next:** the team tries it on Render. This is separate from Claude's own two-mode builder (Blocks and Chips), which is still uncommitted on `main`. The two D-055 entries will need reconciling if both are kept.

---

## 5 Nov 2026: database model as a Word file

**Asked:** a .docx of the data model.

**Done:** added `docs/data-model.docx`, built from `docs/data-model.md`. It's A4, 14 pages, with the ERDs as images, the coloured draw.io overview on a landscape page, and every attribute table and example. It passes the Word format checks and was checked page by page through Word's PDF export. It's a snapshot: if `data-model.md` changes, the .docx needs rebuilding.

**Next:** unchanged. Set up Render (`deploy/README.md`).

---

## 5 Nov 2026: database guide narrowed to the model

**Asked:** no queries in the database guide. Just the model, attributes, relationships, what each table holds and example data.

**Done:** rewrote `docs/data-model.md`. It now has the ERD, a relationships table, and for every table what it holds, its attributes (type, required, description), its relationships and example data from the seed. `contest.config` gets the same treatment. Removed the queries, lifecycles, app-enforced rules, how-to-change and known-gaps sections. Both Mermaid diagrams render.

**Next:** unchanged. Set up Render (`deploy/README.md`).

---

## 4 Nov 2026: database guide for developers

**Asked:** a document on the database model, with an ERD, that developers can use as a guide to the structure.

**Done:** rewrote `docs/data-model.md` as a database guide:
- a Mermaid ERD of all nine tables (GitHub draws it), with foreign keys and JSON links told apart, plus the existing draw.io diagram;
- a reference for every table: columns, keys, what each column means and what the app checks;
- the structure inside `contest.config`, with a diagram and a cut-down MDRT 2026 example;
- rule and contest lifecycles as state diagrams;
- a table of the rules the app enforces rather than the database;
- useful queries, how to make changes, and known gaps.

Checked: every SQL query runs against Neon, all four diagrams render in Mermaid 11, and the claims match the code. That check found that gates use Milestone rules, not Eligibility.

**Next:** unchanged. Set up Render (`deploy/README.md`).

---

## 30 Oct 2026: Pipeline export popup fixed

**Asked:** clicking Pipeline export seemed to do nothing.

**Done:** the popup did open, but about 6,000 px off screen to the right. The backdrop centres popups with CSS grid, and the grid column grew to the width of the longest JSON line (the compiled code). Set `grid-template-columns: minmax(0, 1fr)` on `.modal-backdrop` in `apps/web/src/styles.css`. Checked in the browser: the export popup is centred, long lines scroll inside the code box, Escape closes it, it fills the screen at phone width, and the Delete confirmation still looks right.

**Next:** unchanged. Set up Render (`deploy/README.md`).

---

## 30 Oct 2026: neon deploy

**Asked:** the user signed in to the Neon CLI, so retry `neon deploy`.

**Done:**
- `neon deploy` ran: branch `production` already matched `neon.ts`. It pulled `DATABASE_URL` (now pooled), `DATABASE_URL_UNPOOLED` (direct) and `NEON_BRANCH` into `.env`.
- `migrate()` in `apps/api/src/db.ts` now uses `DATABASE_URL_UNPOOLED` when set, and the app's queries use the pooled `DATABASE_URL` (D-054). Added `DATABASE_URL_UNPOOLED` to `.env.example` and to the Render steps.
- Checked: the type-check passes. All migrations and the seed ran on an empty local database. On Neon, migrations connect to the direct host. The app (health, export, create, upload and delete) works over the pooler host. The Render wrapper runs, with no password.

**Next:** set up Render (`deploy/README.md`).

---

## 30 Oct 2026: demo made public

**Asked:** why is there a demo user and password, and can it be removed? The demo should be public for now.

**Done:** the password was only ever on when `DEMO_PASSWORD` is set, so no code changed. `deploy/README.md` no longer asks for it in the Render setup, and explains how to turn it back on. Decision D-053.

**Next:** unchanged. Run `neon login`, then set up Render.

---

## 30 Oct 2026: app set up on Neon

**Asked:** install the Neon agent skills, then set the app up on Neon (`neon init`, `neon deploy`), wire Postgres in using the skills' advice, and prove it works end to end.

**Done:**
- Installed the Neon CLI (8.14.0) and the Neon agent skills (`.claude/skills/neon*`, `skills-lock.json`).
- `neon init` added `neon.ts` (Postgres only), `@neon/config` and `@neon/env`, and `.neon` to `.gitignore`.
- `neon deploy` couldn't run: the browser sign-in timed out after 60 seconds. The user supplied the connection string instead, which went into `.env` with `sslmode=verify-full`. The local database line is kept as a comment. Decision D-052.
- Loaded the schema and example data into Neon with `npm run db:seed`.
- Checked: `npm run build` and the type-check pass. Against Neon: health, rules, export, contest create, update and delete, and a CSV upload. The rows were confirmed in Neon itself. The Render wrapper also runs against Neon. The test upload was removed afterwards.

**Next:** the user runs `neon login`, then `neon deploy` and `neon env pull` to finish the CLI link. Then create the Render service (`deploy/README.md`).

---

## 30 Oct 2026: free demo hosting

**Asked:** can the app go on Plesk Windows shared hosting (it has MariaDB and MS SQL, no PostgreSQL)? If a rewrite is needed, keep it in a separate folder so the real stack isn't touched. Or suggest a cheap or free host for a demo.

**Done:**
- Explained the Plesk problems: no PostgreSQL, Node under IIS (iisnode), and no sign-in yet. The user chose Render + Neon instead (D-051), so no database rewrite.
- New `deploy/` folder. `deploy/server.mjs` loads the example data on an empty database, starts the API unchanged, serves the built web app, passes `/api` through and can ask for a shared demo password. `deploy/README.md` has the Neon and Render setup steps. Nothing in `apps/` or `packages/` changed.
- Tested locally: the password check, pages, deep links, assets, the API, a CSV upload, and a first start on an empty database (it seeded 21 rules and MDRT 2026).

**Next:** the user creates the Neon and Render accounts and follows `deploy/README.md`.

---

## 30 Oct 2026: data model diagram

**Asked:** draw the data model and ER diagram of how the app stores data in Postgres.

**Done:** added `docs/data-model.md` with an ER diagram (`docs/diagrams/data-model.drawio.png`, editable in draw.io). It shows all eight tables, coloured by area, plus the structure inside `contest.config`. Linked from the architecture doc and CLAUDE.md.

**Next:** unchanged.

---

## 30 Oct 2026: PostgreSQL moved off Docker

**Asked:** Docker was removed by the user's company. Install PostgreSQL directly and set up the database.

**Done:**
- Installed `postgresql@16` with Homebrew. Homebrew didn't create the data folder, so `initdb` was run by hand. The port is set to 5433, and it runs as a Homebrew service that starts at login.
- Created the `contest` user and `contest_configurator` database, so `.env` is unchanged.
- New `scripts/db.sh` behind `npm run db:up` / `db:down`, safe to re-run. Removed `docker-compose.yml`. Decision D-050.
- Ran `npm run db:reset`. The data in the old Docker volume (including the user's "dd" draft) couldn't be recovered, because Docker is gone.
- Checked: health, the contest list, rules, export, creating and deleting a contest, and a CSV upload.

**Next:** unchanged. Waiting on the priority-order answer and the other open questions.

---

## 29 Oct 2026 (late): wizard dropdowns no longer cut off

**Asked:** the Derivation Rule and Agent Level dropdowns were cut off by the card around them, hiding some values.

**Done:**
- Wizard cards no longer clip what's inside them (`overflow: hidden` removed; the card head rounds its own corners).
- `MultiSelect` and `RuleSelect` place their list under the button, or above it when the fixed footer leaves too little room. The list's height is capped to the space available, and it scrolls inside.
- Checked in the browser: Derivation Rule opens above the button near the footer and below it higher up; Agent Level shows all seven values.

**Next:** unchanged. Waiting on the priority-order answer and the other open questions.

---

## 29 Oct 2026 (evening): contest wizard built

**Asked:** "Proceed": build the contest configurator to `docs/screens.md`.

**Done:**
- **Rule engine:**
  - rule purposes (D-032, D-048) and new date options (submission period, as on date);
  - template placeholders: Base metric, Derived metric and Milestone value (D-047);
  - purpose checks on output type;
  - 13 tests.
- **New `packages/contest`:** the contest shape, step validation, route labels, status tabs and participant CSV parsing, with 5 tests (D-045).
- **API:**
  - migration `002_contest_wizard.sql`: rule purpose, `lov`, contest columns, usage-keyed `contest_rule`, `contest_file`;
  - endpoints for lists of values, file upload and download, and the contest wizard (save, submit, approve, reject, delete, export).
- **Seed:**
  - the 7 lists of values;
  - 21 rules: the 18 from the spreadsheet plus Production Rule, Milestone Threshold Rule and Highest MDRT Milestone;
  - MDRT 2026 (bulletin 765) filled in through every step.
- **Web:**
  - PRUForce shell and the Contest Setup list with tabs;
  - the six-step wizard, with the `RuleSelect` dropdown and "+ Add Rule" popup, `MultiSelect` (with All and Select All), `FileDrop` and collapsible cards;
  - Lists of values admin page;
  - purpose on the rule editor and library.
- Removed the old contest page and `RuleField`.

**Checked in the browser:**
- Every step renders like the screenshots.
- The Agent Rule dropdown shows the rule list and + Add Rule. Choosing a specific level clears All, and All clears specific levels.
- CSV upload: a bad ID is rejected with its line number, and a good file loads with the duplicate removed.
- "+ Add Rule" from a metric built a derivation rule with the Base metric placeholder, published it and selected it. **Fixed** a bug where a new aggregate opened without a fact table.
- The preview matches the screenshot (routes, "Not Qualified / MDRT / COT / TOT").
- Status flow: Create submits for approval, Reject goes back to Draft with a banner, then resubmit, then Approve, and the contest shows as Ongoing. **Fixed** the tab opened after Approve.
- Next on an empty contest shows field errors. A duplicate bulletin number is blocked. Save & Exit keeps a partial draft.
- Ran the full test suite, type-check and production build. Reset the database to the clean seed afterwards.

**Next:** user review of the app. Open questions 10 to 14: reward option meanings, the reward type list, priority order, time zone, file clean-up.

---

## 29 Oct 2026 (later): screen analysis, Overview and Agent Eligibility

**Asked:** analyse the PRUForce Contest Setup screens one screen at a time, asking questions. **Don't build anything yet.** Most dropdowns are lists of values. The "+ Add Rule" options in dropdowns are where the rule builder links in.

**Done:**
- Analysed the contest list and the Overview and Agent Eligibility steps, and asked the user questions one at a time.
- Wrote the agreed behaviour to `docs/screens.md` and decisions D-016 to D-027.
- Key outcomes:
  - Bulletin Number is the key.
  - Status goes through approval, then follows the dates. One user does everything for now.
  - The submission period and As On Date become new date parameters for rules.
  - Segments are named variables used by later steps, and an agent can be in several.
  - Membership is level AND rule AND CSV.
  - Lists of values live in a table with an admin page.

**Metrics Derivation (same session):**
- Derivation rules are template aggregates with a "Base metric" slot.
- Base metrics are parent + attribute list values, kept independent of the rule.
- A metric is calculated only for its selected segments.
- The same derived name is allowed across cards whose segments don't overlap.
- Rules get a purpose (Eligibility, Derivation, Milestone, Reward).
- Recorded as D-028 to D-032.

**Rewards Qualification (same session):**
- Milestones hold routes and rewards.
- Milestone rules are templates (derived metric and value placeholders).
- Common qualifications are gates.
- Several metrics on a route are summed.
- The reward rule is an extra Yes / No condition.
- A contest can have several Reward Definition blocks.
- Reward options are stored as codes, with draft help text for review.
- Recorded as D-033 to D-040.

**Milestones Display and Content (same session):**
- The preview is read-only, with a "Preview as" segment selector.
- Route labels are generated.
- Create checks every step and submits for approval.
- Files are stored in Postgres.
- Recorded as D-041 to D-044.
- The analysis of all six steps is complete.

**Next:** wait for the user to say proceed, then build to `docs/screens.md`. The draft reward option meanings still need the user's review.

---

## 29 Oct 2026: full app, repo and project memory

**Asked:**
- Ask questions one at a time.
- Make the prototype a full working app where rules can be created, edited and saved, with PostgreSQL in Docker so data persists.
- Set up the GitHub repo in a repo-style layout, move the prototype in, and commit and push as work goes.
- Create Claude's tracking files.
- Add pages to create, edit and delete contests, plus a rule library where rules can be managed, either directly or from the contest screen in a popup.
- Get ready for the contest configurator screens.

**Questions asked (one at a time) and answers:**
- Stack: TypeScript, React + Node.
- Catalogue: seeded in Postgres and editable.
- Versioning: contests pin a published version.
- GitHub: use the SSH key.
- Rule 2: the sheet rules are examples only, not fixed logic.
- Seed: load the examples.

**Done:**
- Made the project folder a clone of `smfahad/contestconfigurator`. Moved `Contest Column.xlsx` to `docs/reference/` and the prototype to `prototype/rule-builder.html`.
- `packages/rule-engine`: ported the prototype's model, validation, plain-English text, Spark SQL and PySpark compilers to TypeScript, with 8 tests. The 18 spreadsheet rules are now seed samples.
- `apps/api`: Fastify API, SQL migration `001_init.sql`, and endpoints for:
  - the catalogue
  - rules (draft, publish, discard, archive, delete, usage)
  - contests (CRUD and pinned rules)
  - the contest pipeline (stages, PySpark and warnings)

  It also has the seed and reset scripts.
- `apps/web`: React app with these pages:
  - Contests: list and form, with a Rules section and a Pipeline view.
  - Rule library: list with filters.
  - Rule editor: the builder ported from the prototype, with Plain English, Stored JSON, Spark SQL, PySpark and Versions tabs.
  - Catalogue: tables, columns and values, plus a function reference.

  `RuleField` is the reusable form field: choose from the library, create in a popup, edit in a popup, or move to the latest version.
- `docker-compose.yml` runs PostgreSQL 16 on port 5433, with the named volume `contest-configurator-pgdata`.
- Wrote `CLAUDE.md` and `docs/` (memory, decisions, open questions, architecture, rule definition, this log).

**Checked in the browser:**
- Edited a rule, saved a draft and published v2.
- The contest kept v1 and offered v2. Moving it to v2 showed the expected version warnings in the pipeline.
- Created a rule in the popup from a contest and added it with "Publish and use". It landed in stage 4.
- Created a rule from the library page; the page moved to the rule's own URL, and deleting it worked.
- The library picker search works, and rules already on the contest are disabled.
- The Catalogue page works.
- API guards: deleting a used rule, renaming a published output, publishing an incomplete rule, a duplicate output, deleting a used column, archiving.
- Data survived a database restart. Found and fixed an API crash when the database restarts (no pool error handler).
- Reset the database to the clean seed afterwards.

**Next:** the user will share the contest configurator high-level screens.

---

## 28 Oct 2026: design and prototype

- Designed a structured rule builder in place of free-text expressions. Explained how it compiles to Databricks and how rules are stored.
- Built a clickable single-file prototype. Added CASE / If-then formulas.
- Analysed `Contest Column.xlsx` (18 rules) and rebuilt the prototype around it. The rules fall into four patterns: flags, SUM aggregates, formulas, and rules reading other rules. Removed the sample-data test panel.
- Published as a private artifact: https://claude.ai/artifact/S3ugLSK76FwKhG3fKkQ3Wm
