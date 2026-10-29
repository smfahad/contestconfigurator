# Open questions

Ask these one at a time when they become relevant. Move answered ones to the bottom with the answer and date.

## Open

1. **Remaining screens.** Overview and Agent Eligibility are analysed (`docs/screens.md`). Still to analyse: Metrics Derivation, Rewards Qualification, Milestones Display (screenshots to come) and Content (screenshots to come). Then: the data model and hierarchy.
2. **How does the pipeline read configurations?** It could read Postgres directly, read an exported JSON or Delta table per contest, or call an API. And does it run the stored `compiled_pyspark`, or compile `definition` itself with a Python port of the rule engine?
3. **Users and permissions.** Contests have an approval step (D-018), but for now one user does everything. Later: real sign-in, maker and approver roles, and whether rule versions need approval too.
4. **Changing approved contests.** Approved contests are locked (D-018). Can an approved or ongoing contest be reopened, and does that go back through approval?
5. **Catalogue source.** It is seeded and editable now. Should it sync from Databricks Unity Catalog later, and who owns it (the data team?)?
6. **Hosting.** Local Docker for now. Where will it run: Custom D infrastructure, the client's cloud, or Databricks Apps?
7. **Thresholds as contest settings.** Thresholds (398,400 and so on) and the rookie window are typed into rules. Should contests have their own parameters that rules can reference, so a new year's contest only changes values?

## Answered

- **Overview screen** (29 Oct 2026): Visible Until must be on or after the end date (D-016). The submission period is a separate window for rules (D-017). Status: approval, then dates, with one user doing everything for now (D-018). Saving: save any time, check on Next (D-019). Bulletin Number is unique and alphanumeric (D-020). Match the PRUForce look (D-021).
- **Agent Eligibility screen** (29 Oct 2026): segments are named variables, and an agent can be in several (D-022). Membership: level AND rule AND CSV (D-022). As On Date is a snapshot date for checks (D-023). The agent rule picker lists all rules but only Y/N ones can be selected (D-024). The CSV has one ID column and is checked on upload (D-025). Lists of values go in a table with an admin page (D-026). "All" levels includes future levels (D-027).
- **Tech stack?** TypeScript, React and Node with PostgreSQL in Docker (29 Oct 2026). See D-006.
- **Where does the catalogue come from?** It's seeded in Postgres and editable in the app (29 Oct 2026). See D-007.
- **What happens to contests when a rule changes?** They keep a pinned published version (29 Oct 2026). See D-008.
- **Rule 2 (NON_ROOKIE) logic, PART_A/PART_B, the date column name, rule 3's date filter, ELIGIBLE_ vs DERIVED_ names, event types and products?** These aren't app questions: the spreadsheet rules are only examples of what users build (29 Oct 2026). See D-009.
- **Should the example rules be loaded?** Yes, as editable examples (29 Oct 2026). See D-010.
- **GitHub access?** Push over SSH as `smfahad`. The `gh` CLI account on this machine is suspended (29 Oct 2026).
