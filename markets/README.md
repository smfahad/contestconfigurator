# Market settings

The same code runs in every market. Each market has its own deployment and database, and one file here lists its businesses (D-085). `MARKET` says which file a deployment uses: `MARKET=malaysia` reads `markets/malaysia.json`. The app won't start without it.

| Setting | What it is |
|---|---|
| `name` | The market's name. |
| `time_zone` | Which day counts as "today" for the Scheduled, Ongoing and Ended tabs. |
| `businesses` | One entry per business. The first one opens by default, unless another has `keeps_common`. |

Each business has:

| Setting | What it is |
|---|---|
| `code` | Short name on screen, what a contest's `scope` saves, and (in lower case) what addresses use: `/pamb/contests`. Capitals, numbers and `_`, and not `COMMON`, `API` or `ASSETS`. Don't change it once there are contests. |
| `name` | Full name. |
| `schema` | Its PostgreSQL schema. Created the first time the app starts. Never sent to the browser. |
| `keeps_common` | `true` on the one business that keeps contests for every business. Leave it out everywhere if contests are never shared. |
| `agents` | The agent table column and value that pick out this business's agents. Needed when there is more than one business. |

With one business there is no switch, and nobody is asked who a contest is for.

**To add a market:** copy a file from `examples/`, fill it in, set `MARKET` and `DATABASE_URL`, and start the app. It creates the schemas. Then load that market's own catalogue, lists and rules.

The app won't start on a database that holds a business its settings don't list, so one market can't be pointed at another's database by mistake.
