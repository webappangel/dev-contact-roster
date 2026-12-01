import csv
import io

from openpyxl import Workbook
from openpyxl.styles import Font
from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import Contact

HEADERS = ["ID", "Username", "Gmail", "Platform", "Public Profile URL", "Discovery Date"]


def _rows(db: Session, platform: str | None):
    q = select(Contact).order_by(Contact.id)
    if platform:
        q = q.where(Contact.platform == platform)
    for c in db.scalars(q):
        yield [c.id, c.username or "", c.gmail or "", c.platform, c.profile_url or "",
               c.discovery_date.strftime("%Y-%m-%d %H:%M")]


def to_csv(db: Session, platform: str | None = None) -> bytes:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(HEADERS)
    w.writerows(_rows(db, platform))
    return ("﻿" + buf.getvalue()).encode("utf-8")  # BOM so Excel reads UTF-8


def to_xlsx(db: Session, platform: str | None = None) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Contacts"
    ws.append(HEADERS)
    for cell in ws[1]:
        cell.font = Font(bold=True)
    for row in _rows(db, platform):
        ws.append(row)
    for col, width in zip("ABCDEF", (8, 24, 32, 16, 48, 18)):
        ws.column_dimensions[col].width = width
    ws.freeze_panes = "A2"
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
