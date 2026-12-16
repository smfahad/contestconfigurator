# Demo deployment: Render + Neon

A free hosted copy of the app for people to try. Render runs the app and Neon holds the PostgreSQL database. The app's own code isn't changed for this: `deploy/server.mjs` wraps it (D-051).

What `deploy/server.mjs` does on each start:

1. Runs the database updates, then loads the example data **only if the database is empty**.
2. Starts the API exactly as `npm start` does.
3. Serves the built web app and passes `/api` requests to the API, all on Render's port.
4. The demo is **public** by default (D-053). If `DEMO_PASSWORD` is set, it asks for a user name and password before showing anything. That's there for when the demo should be private again, because the app has no sign-in yet.

## Costs and limits (checked 30 Oct 2026)

- **Render free web service:** it goes to sleep after 15 minutes with no visitors. The next visit takes about a minute to wake it. There are 750 free hours a month, which covers one service running all month.
- **Neon free plan:** 0.5 GB of storage and 100 compute hours a month. The database also sleeps when idle and wakes in about a second. The demo data is a few MB.
- To stop the sleeping, Render's cheapest paid instance is USD 7 a month.

Render's own free PostgreSQL is deleted after 30 days, which is why the database is on Neon.

## One-off setup

### 1. Neon (the database): done

The Neon project already exists (project `rapid-dream-98511756`, branch `production`, Singapore), and the example data is loaded (D-052). `neon env pull` wrote two connection strings into your local `.env`: `DATABASE_URL` is pooled (host name ends in `-pooler`) for the app's queries, and `DATABASE_URL_UNPOOLED` is direct, for the database updates that run on each start (D-054). Copy both into Render.

### 2. Render (the app)

1. Sign up at [render.com](https://render.com) with the GitHub account that can see `smfahad/contestconfigurator`.
2. Click **New > Web Service** and pick the repository.
3. Fill in:

   | Setting | Value |
   |---|---|
   | Name | `contest-configurator` (this becomes the web address) |
   | Region | Singapore |
   | Branch | `main` |
   | Language | Node |
   | Build command | `npm ci --include=dev && npm run build` |
   | Start command | `node deploy/server.mjs` |
   | Instance type | Free |

4. Under **Environment variables**, add:

   | Key | Value |
   |---|---|
   | `NODE_VERSION` | `22` |
   | `DATABASE_URL` | Neon's pooled connection string, from `.env` |
   | `DATABASE_URL_UNPOOLED` | Neon's direct connection string, from `.env` |
   | `MARKET` | optional; `malaysia` if left out. Another market needs its own settings file, deployment and database (`markets/README.md`) |

5. Under **Advanced**, set **Health check path** to `/api/health`.
6. Click **Deploy**. The first deploy takes a few minutes. The log ends with `Demo running on port …`.

The demo is then at `https://contest-configurator.onrender.com` (or whatever name Render gave it). Anyone with the link can use it, and change or delete anything in it, because there's no sign-in yet.

## PAMB and PBTB (D-076, D-084)

The live database was split into the `pamb`, `pbtb` and `shared` schemas on 16 Dec 2026. A build from before the split (for example the `v1` branch) finds no tables on it and makes its own in `public`. It doesn't harm the real data, but it shows an empty app, so point old builds at a local database.

To split another database made before then: back it up, run `npm run db:split` to see what would move, then `npm run db:split -- --apply`, then deploy.

## After that

- **Updates:** every push to `main` redeploys automatically.
- **Start the demo data again:** run this on your Mac. Your `.env` points at Neon, so it wipes the live Neon database, both PAMB and PBTB, and reloads the examples.

  ```bash
  npm run db:reset
  ```

- **Make it private:** in Render, add `DEMO_PASSWORD` (and optionally `DEMO_USER`, which is `demo` if left out). Render restarts it on its own, and visitors are then asked to sign in. Delete the variable to make it public again.

## Trying it locally

```bash
npm run build
PORT=8080 node deploy/server.mjs
```

Then open http://localhost:8080. It uses the database in `.env`. Stop `npm run dev` first, or set `API_PORT=3101` so the two don't clash.
