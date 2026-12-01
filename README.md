# Dev Contact Roster

A small app that keeps a clean list of freelance developers: **username + Gmail**, plus platform, public profile link and the date they were added. It comes with a dashboard and CSV/Excel export.

Stack: Python, FastAPI, PostgreSQL, React (Vite).

## Where the data comes from

The app stores only data that people chose to share:

1. **Public join form** (`#/join`). Developers add themselves and tick a consent box.
2. **CSV import** (`#/import`) of contacts you already own.
3. **Scheduled run.** Every `SCHEDULE_MINUTES` it imports any CSV dropped into `backend/imports/`, then runs a duplicate sweep.

It does **not** scrape Upwork, Freelancer, Fiverr, Guru, PeoplePerHour, Contra, Workana or Truelancer. Those sites forbid scraping in their terms and hide contact emails, so a scraper would break their rules and find almost nothing. It never guesses emails, and it never sends emails.

Anyone can remove their own record on the opt-out page (`#/optout`).

## Data rules

| Rule | How |
|---|---|
| Only Gmail | `@gmail.com` / `@googlemail.com`, with Gmail's own length and character rules |
| No duplicate Gmail | dots, `+tags` and case are folded, so `Jane.Dev+x@gmail.com` = `janedev@gmail.com` |
| No duplicate username | unique per platform, case-insensitive |
| Must be useful | each record needs a username or a Gmail |
| Profile link | must be on the platform named in the record |

## Database

`contacts`: id, username, gmail, platform, profile_url, discovery_date, plus internal `username_key`, `gmail_key`, `source` and `consent_at`.
`runs`: the search/import history shown on the dashboard.

Tables are created automatically on first start.

## Run with Docker (PostgreSQL)

```bash
cp .env.example .env        # set POSTGRES_PASSWORD and ADMIN_KEY
docker compose up -d --build
```

Open http://localhost:8080 and sign in with your `ADMIN_KEY`.

## Run locally without Docker

```bash
# backend (uses SQLite unless DATABASE_URL is set)
cd backend
python -m venv .venv && .venv/Scripts/activate      # Windows; use bin/activate on Mac/Linux
pip install -r requirements.txt
set ADMIN_KEY=dev-key                               # export ADMIN_KEY=dev-key on Mac/Linux
uvicorn app.main:app --reload

# frontend
cd frontend
npm install
npm run dev                                         # http://localhost:5173
```

To use PostgreSQL locally, set `DATABASE_URL=postgresql+psycopg://user:pass@localhost:5432/roster`.

## Tests

```bash
cd backend && python -m pytest -q
```

## Demo build

`npm run build:demo` builds a static copy that runs fully in the browser with fake sample data (no server). That is the version on GitHub Pages.

## API

| Method | Path | Access |
|---|---|---|
| POST | `/api/signup` | public, rate limited, consent required |
| POST | `/api/optout` | public, rate limited |
| GET | `/api/stats` | admin |
| GET | `/api/contacts?platform=&q=&page=` | admin |
| DELETE | `/api/contacts/{id}` | admin |
| POST | `/api/import` (multipart `file`) | admin |
| GET | `/api/history` | admin |
| POST | `/api/runs` (run the scheduled job now) | admin |
| GET | `/api/export.csv`, `/api/export.xlsx` | admin |

Admin calls send the header `X-Admin-Key`. Interactive docs: `http://localhost:8000/docs`.

### Tests on PostgreSQL

```bash
TEST_DATABASE_URL=postgresql+psycopg://user:pass@localhost:5432/roster_test python -m pytest -q
```

The test run drops and recreates the tables in that database, so point it at a throwaway database.
