"""Scheduled run: imports CSV files dropped into IMPORT_DIR, then runs a dedupe sweep.
It never visits or scrapes freelance platforms."""
import logging
import shutil
from datetime import datetime, timezone
from pathlib import Path

from apscheduler.schedulers.background import BackgroundScheduler

from . import config
from .db import SessionLocal
from .models import Run
from .service import dedupe_sweep, import_csv
from .validation import Invalid

log = logging.getLogger("roster.scheduler")
_scheduler: BackgroundScheduler | None = None


def run_scheduled() -> Run:
    inbox = Path(config.IMPORT_DIR)
    done = inbox / "done"
    done.mkdir(parents=True, exist_ok=True)
    summary = Run(kind="scheduled", started_at=datetime.now(timezone.utc), added=0, duplicates=0, rejected=0, removed=0)
    files = []
    with SessionLocal() as db:
        for f in sorted(inbox.glob("*.csv")):
            try:
                r = import_csv(db, f.read_text(encoding="utf-8-sig"), note=f"file {f.name}")
                summary.added += r.added
                summary.duplicates += r.duplicates
                summary.rejected += r.rejected
            except Invalid as e:
                db.rollback()
                log.warning("skipped %s: %s", f.name, e)
                summary.rejected += 1
            shutil.move(str(f), done / f"{datetime.now():%Y%m%d%H%M%S}_{f.name}")
            files.append(f.name)
        summary.removed = dedupe_sweep(db)
        summary.note = f"{len(files)} file(s): {', '.join(files)}" if files else "no new files"
        summary.finished_at = datetime.now(timezone.utc)
        db.add(summary)
        db.commit()
    return summary


def start():
    global _scheduler
    if _scheduler:
        return
    _scheduler = BackgroundScheduler(timezone="UTC")
    _scheduler.add_job(run_scheduled, "interval", minutes=config.SCHEDULE_MINUTES,
                       id="scheduled_run", max_instances=1, coalesce=True)
    _scheduler.start()


def stop():
    global _scheduler
    if _scheduler:
        _scheduler.shutdown(wait=False)
        _scheduler = None


def next_run_iso() -> str | None:
    job = _scheduler.get_job("scheduled_run") if _scheduler else None
    return job.next_run_time.isoformat() if job and job.next_run_time else None
