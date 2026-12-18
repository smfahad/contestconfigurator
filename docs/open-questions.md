# Open questions

Ask these one at a time when they become relevant. Move answered ones to the bottom with the answer and date.

## Open

1. **Data model and hierarchy.** All six screens are analysed (`docs/screens.md`). The user may still share the data model and hierarchy, which could refine the analysis.
2. **How does the pipeline read configurations?** It could read Postgres directly, read an exported JSON or Delta table per contest, or call an API. And does it run the stored `compiled_pyspark`, or compile `definition` itself with a Python port of the rule engine?
3. **Users and permissions.** Contests have an approval step (D-018), but for now one user does everything. Later: real sign-in, maker and approver roles, and whether rule versions need approval too.
4. **Changing approved contests.** Approved contests are locked (D-018). Can an approved or ongoing contest be reopened, and does that go back through approval?
5. **Catalogue source.** It is seeded and editable now. Should it sync from Databricks Unity Catalog later, and who owns it (the data team?)?
6. **Hosting.** The database is on Neon (D-052), with a free demo on Render (D-051). Where will the real app run: Custom D infrastructure, the client's cloud, or Databricks Apps?
8. **Base metric and rule compatibility.** These are kept independent for now (D-028), and since D-066 the base metric doesn't change the calculation. Should we later warn when a card's derivation rule doesn't read its base metric's column?
9. **TPC as a base metric.** TPC lives in the metric store, one row per agent, not in a fact table. With complete rules (D-066), a TPC derivation rule reads the metric store's columns itself, so this is now part of question 20.
10. **Reward option meanings.** Review the draft meanings for Reward Resolution, Cap Instance, Recurrence and Total Rewards in `docs/screens.md`, especially "Total" vs "Per Contest" and "Every Active Agent".
11. **Reward Type list.** Only "Digital Recognition" is known. What are the other reward types? Do some need extra fields, for example a cash amount?
12. **Milestone priority order.** The spec (D-033) says priority 1 is the top tier, so the seed has TOT 1, COT 2, MDRT 3. But the screenshot shows MDRT as priority 01. Is priority 1 the lowest tier, the highest, or just the order routes are checked in?
13. **Which day is "today"?** Scheduled, Ongoing and Ended are worked out on the server in the market's `time_zone` (D-085). Malaysia's is still Pacific/Auckland. Should it be Asia/Kuala_Lumpur?
14. **Unused uploads.** Files are uploaded before a contest is saved, so abandoned uploads stay in `contest_file`. Should there be a clean-up job?
15. **As On Date outside segments.** In the pipeline script, a rule that uses the As On Date gets the segment's date only as a segment's agent rule. Used as a qualification, milestone or reward rule, the date is empty, so the rule is never Y. Should those uses take a date too, for example the contest end date?
16. **Join key per table.** The engine joins and groups every table on AGENT_CODE, but AGENT_PRODUCTION_CONTEST (which the 2027 MDRT Series' FYP reads, D-072), AGENT_DIM and AGENT_PRODUCTION_CONTEST_OLD (added 19 Nov 2026) use AGENT_ID. Should each catalogue table name its key column? Should agent-level tables be checked for one row per agent?
17. **PWP eligibility and rookies.** ARVIJ-225 Rule 1 starts "WHEN ROOKIE_AGENT_FLAG = 'N'", which would leave rookies out, but the IPR rule and the sign-off comments let rookies qualify. PWP_AGENT_ELIGIBILITY_RULE doesn't exclude rookies (D-063). Is that right?
18. **Story contest dates.** None of the six stories gives contest dates. PWP, PRUMDA, Top Achievers, RAAP, Presidents' Club and the 2027 MDRT Series are all set to 1 Jan to 31 Dec 2026, visible until 31 Mar 2027 (D-063, D-067). What are the real contest and display dates?
20. **TPC and IPR from the metric store.** The client says TPC, IPR and case count come from the metric store directly. Which table and columns hold them, at what grain (one row per agent, or a YTD snapshot per day), and with what types? AGENT_PRODUCTION_CONTEST has YTD TPC columns typed as text. Once known, PWP's six helper totals can go (D-064). PRUMDA assumes four agent-level METRIC_STORE columns, one row per leader: DIRECT_UNIT_TPC, GROUP_TPC, DIRECT_UNIT_IPR and GROUP_IPR (D-067). Are those the real names, and is the leader the unit leader (UNIT_LEADER_ID) and AM upline (AM_UPLINE_ID) the story groups by? From the story review (28 Nov 2026): does the metric store's TPC give part A alone when part A or part B is 0 or less, as the PRUMDA and RAAP stories quote (PWP's rule uses plain A + smaller of (B, 25% of A))? Are PRUMDA's unit and group TPC capped once on the totals, or added up from each agent's capped TPC as RAAP does? Do the PART_A/PART_B columns include takaful (Presidents' Club treats them as PAMB only, 765 and the 2027 MDRT Series as everything)? And does VALIDATED_NEW_AGENT already mean contracted this year, not rejoined and not immediate family?
21. **Rankings and team roll-ups.** The engine now has Ranking and Team total rule types (D-068). Still open: should a ranking rank only the candidates (Presidents' Club, Top Achievers) or everyone in the region, filtered afterwards (RAAP's wording, which lets non-candidates take places)? And does a leader count towards their own unit or group total?
23. **Contest dates in rule SQL.** Rules use `:contest_start_date` and `:contest_end_date` so one rule works for any contest (D-004). Should the rule library's SQL show a contest's dates filled in, so it runs as it is?
24. **What the Base Metric and Milestone Value are for.** Since D-066 the rules do every calculation, so a card's Base Metric and a route's Derived Metric Name and Milestone Value only describe the metric and the target shown to agents. Should they stay required as the screens have them, be filled in from the chosen rule, or be checked against it?
25. **765's rookie window.** The 2027 MDRT Series is now its own contest with the 2026 window (D-072); this is only about 765 (MDRT 2026). The user had chosen to use 765 for ARVIJ-221 (D-067). The story's rookies were appointed 1 Oct to 31 Dec 2026 and non-rookies before 1 Oct 2026, but 765's ROOKIE_AGENT_RULE and NON_ROOKIE_RULE use 1 Oct 2025. Should those two rules be updated for the 2027 series?
26. **Empty TPC part B.** "Smaller of" skips empty values, so A + Smaller of(B, 25% of A) gives 125% of A when part B is empty. Top Achievers treats an empty part B as 0 (D-069). 765's TPC_WITH_REPRICING_RULE and TPC_WITHOUT_REPRICING_RULE (metric store columns) don't. Should they? Can the metric store's part B be empty?
28. **Story readings for the business to confirm (28 Nov 2026 audit).**
    - VNA: the comments say "25k TPC **or** 90% Current IPR"; the rules (Top Achievers 21, RAAP 16, Presidents' Club 23 and 24) say AND, and the contests use AND.
    - Top Achievers: Top 5 Rookie Agent uses current-year IPR ≥ 90 only (comments allow first-year 85); Top Emerging Group is AM only but Top Emerging DU AM is AM, SAM and GM; Rules 40 to 47 give no top N, so the contests take top 3 for "Top 3 Unit Manager" and "Top 3 DU AM" and 1 for the rest; whether case count is also Top 5 Recruiter's tie-break; a separate PBTB Top Achievers requirement (attached 3 Nov) isn't in this story or built.
    - RAAP: Group and DU Top 3 Recruiter both count direct recruits, so AMs are ranked twice on the same number; unmapped region codes form a fifth "Not mapped" region that can win.
    - PRUMDA: "reward highest tier not required" is still in the offline list, against Rule 17; AC6 shows the direct unit and group levels separately.
    - PWP: AC6 calls the page 2026; Master Wealth Planner and consecutive years are offline and not built.
    - Contest dates for all the story contests (extends question 18).
    - Top Achievers Rule 15: the expression counts Rule 21's qualified VNAs (with the TPC and IPR minimums), which the contest does, but a 25 Nov comment says Rule 15 needs no TPC rule. Which is meant? And is UPLINE_ID the recruiter or the direct unit leader, as the story's note says (D-073)?
    - 2027 MDRT Series: the Reward rule also needs Minimum TPC, which Rule 18 doesn't say (D-072).
    - RAAP: Rules 23, 24 and 33's WEALTH_PLANNER_IPR_QUALIFIED_FLAG aren't built, because the 25 Nov comment uses the personal IPR qualification; AC5 still lists them.
29. **Top 5 MDRT Builder readings (D-075).** Built on 4 Dec 2026, pending the business:
    - Is a "registered 2027 MDRT member" an agent who reached MDRT, COT or TOT in the 2027 MDRT Series (as built), or one who actually registered with MDRT? Rule 16 lists an MDRT_REGISTRATION_DATE column. If registration is meant, the data team needs to supply that column, but it's still only configuration.
    - Should the count cover the leader's direct unit (UNIT_LEADER_ID, as Rule 16 says and as built) or the whole group (AM_UPLINE_ID)?
    - Which minimum TPC applies to the leader (comment 8)? It's built as MDRT Series Rule 8, which needs 340,000 with repricing or 280,000 without for non-rookies.
    - What's the tie-break? Rule 39 gives none, so tied leaders share a place.
    - Both contests must keep the same period for the counts to match the MDRT result (question 18).
30. **PAMB and PBTB schemas (D-076, D-089).** Built and live, with a third schema for contests for both (D-089); the developers' brief is in D-077. Still to settle:
    - What does the PBTB schema start with? Proposed: a copy of PAMB's catalogue and lists of values, and no rules or contests.
    - Do PBTB's source tables have their own names or locations? Each schema's catalogue can point at its own.
    - Who may open the Both business (`pamb_pbtb`)? Since D-089 it can have its own access, apart from PAMB's.
    - Should some people see only one business? That needs sign-in first (question 3).
    - In a PAMB-only contest, does a leader's team total count their PBTB agents, and are rankings only among the contest's own agents?
    - Where does an agent with no business unit belong? Contests for both include them, and PAMB-only and PBTB-only contests leave them out.
31. **PLAI and PLUK settings (D-085).** To add their settings files:
    - What are PLAI's two businesses called, in short and in full? Does it want a third business for contests for both (D-089)?
    - Which agent column and value show the business in PLAI's data?
    - What is PLUK's full name, and which time zone does each market use?
    - Do they need other languages, date formats or number formats? All markets use NZ English formats for now.
    - Will any market have three or more businesses, with contests for only some of them?
32. **Bulletin numbers per business (D-089).** PAMB, PBTB and Both may now each use the same bulletin number. Does anything downstream (Databricks result tables, PRUForce) find a contest by bulletin number alone? If so, it needs to use the business as well. For the data team.
7. **Thresholds as contest settings.** Thresholds (398,400 and so on) and the rookie window are typed into rules. Should contests have their own parameters that rules can reference, so a new year's contest only changes values?

## Answered

- **Should PBTB's list also show the contests for both?** No. They have their own option on the switch, Both (16 Dec 2026). See D-082.
- **Story review gaps** (28 Nov 2026, question 27): fixed. The 2027 MDRT Series is its own contest (D-072); Active and PAMB checks, Presidents' Club Rules 4 and 14, and each contest loading on its own (D-073); the contest script's result lists every rule's answer (D-074). Top Achievers Rule 15 stays as its expression reads, for the business to confirm (question 28).

- **Templates in the rule builder** (28 Nov 2026, question 22): remove them. The builder has no placeholders, every rule is complete, MDRT_01's metric cards use complete rules, and the two template rules are archived (D-066).

- **Can a reward use the contest's own milestones?** (27 Nov 2026) Yes: a reward can pick the milestone that earns it, and Highest Tier Wins keeps only the top one. The reward rule becomes optional (D-064).

- **Overview screen** (29 Oct 2026): Visible Until must be on or after the end date (D-016). The submission period is a separate window for rules (D-017). Status: approval, then dates, with one user doing everything for now (D-018). Saving: save any time, check on Next (D-019). Bulletin Number is unique and alphanumeric (D-020). Match the PRUForce look (D-021).
- **Milestones Display and Content screens** (29 Oct 2026): the preview is read-only, viewed per segment (D-041). Route labels are generated (D-042). Create checks every step and submits for approval (D-043). Files are stored in Postgres for now (D-044).
- **Rewards Qualification screen** (29 Oct 2026): the structure is milestones, then routes and rewards (D-033). Milestone rules are templates with Derived metric and Milestone value placeholders, and common qualifications are gates (D-034). Several metrics on a route are summed (D-035). Rewards belong to a milestone (D-036). The reward rule is an extra Yes / No condition (D-037). A contest can have several Reward Definition blocks (D-038). Route segments are multi-select (D-039). Reward options are stored as codes with draft help text (D-040).
- **Metrics Derivation screen** (29 Oct 2026): the derivation rule is a reusable template with a Base metric slot (D-029). Base metrics are parent + attribute list values, independent of the rule (D-028). Segments limit which agents get the metric (D-030). The same derived name may be used on cards whose segments don't overlap (D-031). Rules have a purpose that filters each dropdown (D-032).
- **Agent Eligibility screen** (29 Oct 2026): segments are named variables, and an agent can be in several (D-022). Membership: level AND rule AND CSV (D-022). As On Date is a snapshot date for checks (D-023). The agent rule picker lists all rules but only Y/N ones can be selected (D-024). The CSV has one ID column and is checked on upload (D-025). Lists of values go in a table with an admin page (D-026). "All" levels includes future levels (D-027).
- **Tech stack?** TypeScript, React and Node with PostgreSQL in Docker (29 Oct 2026). See D-006.
- **Where does the catalogue come from?** It's seeded in Postgres and editable in the app (29 Oct 2026). See D-007.
- **What happens to contests when a rule changes?** They keep a pinned published version (29 Oct 2026). See D-008.
- **Rule 2 (NON_ROOKIE) logic, PART_A/PART_B, the date column name, rule 3's date filter, ELIGIBLE_ vs DERIVED_ names, event types and products?** These aren't app questions: the spreadsheet rules are only examples of what users build (29 Oct 2026). See D-009.
- **Should the example rules be loaded?** Yes, as editable examples (29 Oct 2026). See D-010.
- **GitHub access?** Push over SSH as `smfahad`. The `gh` CLI account on this machine is suspended (29 Oct 2026).
