# Open questions

Ask these one at a time when they become relevant. Move answered ones to the bottom with the answer and date.

## Open

1. **Contest screens and data model.** The user will share the high-level screens, then the data model, hierarchy and dependencies. Which contest form fields use a rule (`RuleField`)? Should each field accept only certain output types, for example only Y/N flags for eligibility?
2. **How does the pipeline read configurations?** It could read Postgres directly, read an exported JSON or Delta table per contest, or call an API. And does it run the stored `compiled_pyspark`, or compile `definition` itself with a Python port of the rule engine?
3. **Users and permissions.** No sign-in yet. Who can create, publish or archive rules, and edit or activate contests? Is there an approval step before a rule version or a contest goes live?
4. **Activating contests.** Should an ACTIVE contest be locked, with no rule changes or version bumps? Should it need every rule to be on its latest version?
5. **Catalogue source.** It is seeded and editable now. Should it sync from Databricks Unity Catalog later, and who owns it (the data team?)?
6. **Hosting.** Local Docker for now. Where will it run: Custom D infrastructure, the client's cloud, or Databricks Apps?
7. **Thresholds as contest settings.** Thresholds (398,400 and so on) and the rookie window are typed into rules. Should contests have their own parameters that rules can reference, so a new year's contest only changes values?

## Answered

- **Tech stack?** TypeScript, React and Node with PostgreSQL in Docker (29 Oct 2026). See D-006.
- **Where does the catalogue come from?** It's seeded in Postgres and editable in the app (29 Oct 2026). See D-007.
- **What happens to contests when a rule changes?** They keep a pinned published version (29 Oct 2026). See D-008.
- **Rule 2 (NON_ROOKIE) logic, PART_A/PART_B, the date column name, rule 3's date filter, ELIGIBLE_ vs DERIVED_ names, event types and products?** These aren't app questions: the spreadsheet rules are only examples of what users build (29 Oct 2026). See D-009.
- **Should the example rules be loaded?** Yes, as editable examples (29 Oct 2026). See D-010.
- **GitHub access?** Push over SSH as `smfahad`. The `gh` CLI account on this machine is suspended (29 Oct 2026).
