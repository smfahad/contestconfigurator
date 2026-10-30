# Demo deployment: Render + Neon

A free hosted copy of the app for people to try. Render runs the app and Neon holds the PostgreSQL database. The app's own code isn't changed for this: `deploy/server.mjs` wraps it (D-051).

What `deploy/server.mjs` does on each start:

1. Runs the database updates, then loads the example data **only if the database is empty**.
2. Starts the API exactly as `npm start` does.
3. Serves the built web app and passes `/api` requests to the API, all on Render's port.
4. If `DEMO_PASSWORD` is set, asks for a user name and password before showing anything, because the app has no sign-in yet.

## Costs and limits (checked 30 Oct 2026)

- **Render free web service:** it goes to sleep after 15 minutes with no visitors. The next visit takes about a minute to wake it. There are 750 free hours a month, which covers one service running all month.
- **Neon free plan:** 0.5 GB of storage and 100 compute hours a month. The database also sleeps when idle and wakes in about a second. The demo data is a few MB.
- To stop the sleeping, Render's cheapest paid instance is USD 7 a month.

Render's own free PostgreSQL is deleted after 30 days, which is why the database is on Neon.

## One-off setup

### 1. Neon (the database)

1. Sign up at [neon.com](https://neon.com).
2. Create a project. Choose **PostgreSQL 16** and the region **AWS Asia Pacific (Singapore)**.
3. On the project dashboard, click **Connect**. Turn **Connection pooling off** and copy the connection string. It looks like `postgresql://user:password@ep-xxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`.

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
   | `DATABASE_URL` | the Neon connection string |
   | `DEMO_PASSWORD` | a password to share with testers |
   | `DEMO_USER` | optional; the user name, `demo` if left out |
   | `APP_TIMEZONE` | optional; `Pacific/Auckland` if left out |

5. Under **Advanced**, set **Health check path** to `/api/health`.
6. Click **Deploy**. The first deploy takes a few minutes. The log ends with `Demo running on port …`.

The demo is then at `https://contest-configurator.onrender.com` (or whatever name Render gave it). Testers sign in with `DEMO_USER` and `DEMO_PASSWORD`.

## After that

- **Updates:** every push to `main` redeploys automatically.
- **Start the demo data again:** run this on your Mac with the Neon connection string. It wipes the Neon database and reloads the examples.

  ```bash
  DATABASE_URL='<neon connection string>' npm run db:reset
  ```

- **Change the password:** edit `DEMO_PASSWORD` in Render. It restarts on its own.

## Trying it locally

```bash
npm run build
PORT=8080 DEMO_PASSWORD=test node deploy/server.mjs
```

Then open http://localhost:8080 and sign in as `demo` / `test`. It uses the database in `.env`. Stop `npm run dev` first, or set `API_PORT=3101` so the two don't clash.
