# Market settings

The same code runs in every market. Each market has its own deployment and database, and one file here lists its businesses (D-085). `MARKET` says which file a deployment uses: `MARKET=malaysia` reads `markets/malaysia.json`. The app won't start without it.

| Setting | What it is |
|---|---|
| `name` | The market's name. |
| `time_zone` | Which day counts as "today" for the Scheduled, Ongoing and Ended tabs. |
| `businesses` | One entry per business, each with its own schema. The first one opens by default. |

Each business has:

| Setting | What it is |
|---|---|
| `code` | Short name, and (in lower case) what addresses use: `/contests/pamb`. Capitals, numbers and `_`. Don't change it once there are contests. |
| `label` | Optional. What the switch and page labels show, if not the code: Malaysia's `PAMB_PBTB` shows as Both. |
| `name` | Full name. |
| `schema` | Its PostgreSQL schema. Created the first time the app starts. Never sent to the browser. |
| `agents` | The agent table column and value that pick out this business's agents. Leave it out for every agent: with one business, or on one entry for contests that cover every business. |

With one business there is no switch.

**Contests for several businesses** are a business of their own (D-089). Malaysia lists `PAMB_PBTB` with its own schema and no `agents`, so its contests cover every agent. A market that doesn't want one leaves it out: PLAI could list just its two businesses, and PLUK has one.

**To add a market:** copy a file from `examples/`, fill it in, set `MARKET` and `DATABASE_URL`, and start the app. It creates the schemas. Then load that market's own catalogue, lists and rules.

The app won't start on a database that holds a business its settings don't list, so one market can't be pointed at another's database by mistake.
