import csv
import io
from datetime import datetime, timezone

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from .models import Contact, Run
from .validation import Invalid, clean_gmail, clean_platform, clean_profile_url, clean_username

TRUE_WORDS = ("1", "yes", "true", "y")


def _now():
    return datetime.now(timezone.utc)


def build_contact(raw: dict, source: str, consent: bool) -> Contact:
    platform = clean_platform(raw.get("platform", ""))
    username, ukey = clean_username(raw.get("username"))
    gmail, gkey = clean_gmail(raw.get("gmail"))
    if not username and not gmail:
        raise Invalid("needs a username or a Gmail address")
    return Contact(
        username=username,
        username_key=ukey,
        gmail=gmail,
        gmail_key=gkey,
        platform=platform,
        profile_url=clean_profile_url(raw.get("profile_url"), platform),
        source=source,
        consent_at=_now() if consent else None,
    )


def is_duplicate(db: Session, c: Contact) -> bool:
    conds = []
    if c.gmail_key:
        conds.append(Contact.gmail_key == c.gmail_key)
    if c.username_key:
        conds.append((Contact.username_key == c.username_key) & (Contact.platform == c.platform))
    return db.scalar(select(Contact.id).where(or_(*conds)).limit(1)) is not None


def add_one(db: Session, raw: dict, source: str, consent: bool) -> str:
    """Returns 'added' or 'duplicate'. Raises Invalid for bad data."""
    c = build_contact(raw, source, consent)
    if is_duplicate(db, c):
        return "duplicate"
    db.add(c)
    db.flush()
    return "added"


def import_csv(db: Session, text: str, kind: str = "import", note: str | None = None) -> Run:
    run = Run(kind=kind, note=note, started_at=_now(), added=0, duplicates=0, rejected=0, removed=0)
    reader = csv.DictReader(io.StringIO(text))
    headers = {h.strip().lower() for h in (reader.fieldnames or []) if h}
    if "platform" not in headers or not headers & {"username", "gmail"}:
        raise Invalid("CSV needs a 'platform' column and a 'username' or 'gmail' column")
    errors = []
    for i, row in enumerate(reader, start=2):
        row = {(k or "").strip().lower(): (v or "").strip() for k, v in row.items() if k}
        try:
            consent = row.get("consent", "").lower() in TRUE_WORDS
            if add_one(db, row, "import", consent) == "added":
                run.added += 1
            else:
                run.duplicates += 1
        except Invalid as e:
            run.rejected += 1
            if len(errors) < 5:
                errors.append(f"row {i}: {e}")
    if errors:
        run.note = ((note + " | ") if note else "") + "; ".join(errors)
    run.finished_at = _now()
    db.add(run)
    db.commit()
    return run


def dedupe_sweep(db: Session) -> int:
    """Safety net: removes later copies if data was written outside the API."""
    removed = 0
    seen_g, seen_u = set(), set()
    for c in db.scalars(select(Contact).order_by(Contact.id)).all():
        ukey = (c.platform, c.username_key) if c.username_key else None
        if (c.gmail_key and c.gmail_key in seen_g) or (ukey and ukey in seen_u):
            db.delete(c)
            removed += 1
            continue
        if c.gmail_key:
            seen_g.add(c.gmail_key)
        if ukey:
            seen_u.add(ukey)
    db.commit()
    return removed


def opt_out(db: Session, gmail: str | None, username: str | None, platform: str | None) -> int:
    conds = []
    if gmail:
        _, gkey = clean_gmail(gmail)
        conds.append(Contact.gmail_key == gkey)
    if username and platform:
        _, ukey = clean_username(username)
        conds.append((Contact.username_key == ukey) & (Contact.platform == clean_platform(platform)))
    if not conds:
        raise Invalid("give your Gmail, or your username and platform")
    rows = db.scalars(select(Contact).where(or_(*conds))).all()
    for r in rows:
        db.delete(r)
    t = _now()
    db.add(Run(kind="optout", removed=len(rows), added=0, duplicates=0, rejected=0, started_at=t, finished_at=t))
    db.commit()
    return len(rows)
