import hmac
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import Depends, FastAPI, File, Header, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from . import config, exports, scheduler
from .db import Base, engine, get_db
from .models import Contact, Run
from .service import add_one, import_csv, opt_out
from .validation import PLATFORMS, Invalid, clean_platform


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(engine)
    if config.ENABLE_SCHEDULER:
        scheduler.start()
    yield
    scheduler.stop()


app = FastAPI(title="Developer Contact Roster", version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=config.CORS_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------- auth + rate limit ----------

def require_admin(x_admin_key: str = Header(default="")):
    if not hmac.compare_digest(x_admin_key, config.ADMIN_KEY):
        raise HTTPException(401, "admin key required")


_hits: dict[str, deque] = defaultdict(deque)


def rate_limit(request: Request, limit: int = 10, window: int = 60):
    ip = request.client.host if request.client else "?"
    q, now = _hits[ip], time.monotonic()
    while q and now - q[0] > window:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(429, "too many requests, try again in a minute")
    q.append(now)


# ---------- schemas ----------

class SignupIn(BaseModel):
    username: str = Field(min_length=2, max_length=60)
    gmail: str | None = Field(default=None, max_length=120)
    platform: str
    profile_url: str | None = Field(default=None, max_length=300)
    consent: bool


class OptOutIn(BaseModel):
    gmail: str | None = None
    username: str | None = None
    platform: str | None = None


def contact_out(c: Contact) -> dict:
    return {
        "id": c.id, "username": c.username, "gmail": c.gmail, "platform": c.platform,
        "profile_url": c.profile_url, "source": c.source,
        "consent": c.consent_at is not None, "discovery_date": c.discovery_date.isoformat(),
    }


def run_out(r: Run) -> dict:
    return {
        "id": r.id, "kind": r.kind, "started_at": r.started_at.isoformat(),
        "finished_at": r.finished_at.isoformat() if r.finished_at else None,
        "added": r.added, "duplicates": r.duplicates, "rejected": r.rejected,
        "removed": r.removed, "note": r.note,
    }


# ---------- public ----------

@app.get("/api/health")
def health():
    return {"ok": True}


@app.get("/api/platforms")
def platforms():
    return list(PLATFORMS)


@app.post("/api/signup", dependencies=[Depends(rate_limit)])
def signup(body: SignupIn, db: Session = Depends(get_db)):
    if not body.consent:
        raise HTTPException(400, "consent is required to be listed")
    try:
        result = add_one(db, body.model_dump(), "signup", consent=True)
    except Invalid as e:
        raise HTTPException(422, str(e))
    t = datetime.now(timezone.utc)
    db.add(Run(kind="signup", added=int(result == "added"), duplicates=int(result == "duplicate"),
               rejected=0, removed=0, started_at=t, finished_at=t))
    db.commit()
    return {"status": result}


@app.post("/api/optout", dependencies=[Depends(rate_limit)])
def optout(body: OptOutIn, db: Session = Depends(get_db)):
    try:
        removed = opt_out(db, body.gmail, body.username, body.platform)
    except Invalid as e:
        raise HTTPException(422, str(e))
    return {"removed": removed}


# ---------- admin ----------

admin = [Depends(require_admin)]


@app.get("/api/stats", dependencies=admin)
def stats(db: Session = Depends(get_db)):
    by_platform = dict(db.execute(
        select(Contact.platform, func.count()).group_by(Contact.platform)).all())
    gmail_by_platform = dict(db.execute(
        select(Contact.platform, func.count()).where(Contact.gmail.is_not(None))
        .group_by(Contact.platform)).all())
    return {
        "usernames": db.scalar(select(func.count()).where(Contact.username.is_not(None))),
        "gmails": db.scalar(select(func.count()).where(Contact.gmail.is_not(None))),
        "total": db.scalar(select(func.count()).select_from(Contact)),
        "by_platform": [
            {"platform": p, "total": by_platform.get(p, 0), "gmails": gmail_by_platform.get(p, 0)}
            for p in PLATFORMS
        ],
        "next_scheduled_run": scheduler.next_run_iso(),
    }


@app.get("/api/contacts", dependencies=admin)
def list_contacts(
    db: Session = Depends(get_db),
    platform: str | None = None,
    q: str | None = None,
    page: int = Query(1, ge=1),
    size: int = Query(25, ge=1, le=200),
):
    stmt = select(Contact)
    if platform:
        stmt = stmt.where(Contact.platform == platform)
    if q:
        like = f"%{q.lower()}%"
        stmt = stmt.where(or_(Contact.username_key.like(like), Contact.gmail.like(like)))
    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = db.scalars(stmt.order_by(Contact.id.desc()).offset((page - 1) * size).limit(size)).all()
    return {"total": total, "page": page, "size": size, "items": [contact_out(c) for c in rows]}


@app.delete("/api/contacts/{cid}", dependencies=admin)
def delete_contact(cid: int, db: Session = Depends(get_db)):
    c = db.get(Contact, cid)
    if not c:
        raise HTTPException(404, "not found")
    db.delete(c)
    db.commit()
    return {"deleted": cid}


@app.post("/api/import", dependencies=admin)
async def upload_csv(file: UploadFile = File(...), db: Session = Depends(get_db)):
    raw = await file.read()
    if len(raw) > 5_000_000:
        raise HTTPException(413, "file too large (5 MB max)")
    try:
        run = import_csv(db, raw.decode("utf-8-sig"), note=f"upload {file.filename}")
    except (Invalid, UnicodeDecodeError) as e:
        raise HTTPException(422, str(e))
    return run_out(run)


@app.get("/api/history", dependencies=admin)
def history(db: Session = Depends(get_db), limit: int = Query(50, ge=1, le=500)):
    rows = db.scalars(select(Run).order_by(Run.id.desc()).limit(limit)).all()
    return [run_out(r) for r in rows]


@app.post("/api/runs", dependencies=admin)
def run_now():
    return run_out(scheduler.run_scheduled())


def _platform_param(platform: str | None) -> str | None:
    if not platform:
        return None
    try:
        return clean_platform(platform)
    except Invalid as e:
        raise HTTPException(422, str(e))


@app.get("/api/export.csv", dependencies=admin)
def export_csv(platform: str | None = None, db: Session = Depends(get_db)):
    data = exports.to_csv(db, _platform_param(platform))
    return Response(data, media_type="text/csv",
                    headers={"Content-Disposition": 'attachment; filename="contacts.csv"'})


@app.get("/api/export.xlsx", dependencies=admin)
def export_xlsx(platform: str | None = None, db: Session = Depends(get_db)):
    data = exports.to_xlsx(db, _platform_param(platform))
    return Response(data, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": 'attachment; filename="contacts.xlsx"'})
