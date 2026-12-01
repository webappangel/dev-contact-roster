"""Rules for what may be stored. Nothing here guesses or generates addresses."""
import re
from urllib.parse import urlparse

PLATFORMS = {
    "upwork": ("upwork.com",),
    "freelancer": ("freelancer.com",),
    "fiverr": ("fiverr.com",),
    "guru": ("guru.com",),
    "peopleperhour": ("peopleperhour.com",),
    "contra": ("contra.com",),
    "workana": ("workana.com",),
    "truelancer": ("truelancer.com",),
    "other": (),
}

_GMAIL = re.compile(r"^[a-z0-9](?:[a-z0-9.+]*[a-z0-9])?@(gmail\.com|googlemail\.com)$")
_USERNAME = re.compile(r"^[A-Za-z0-9_.\-]{2,60}$")


class Invalid(ValueError):
    pass


def clean_platform(value: str) -> str:
    p = (value or "").strip().lower().replace(" ", "").replace(".com", "")
    if p not in PLATFORMS:
        raise Invalid(f"unknown platform '{value}'")
    return p


def clean_username(value: str | None) -> tuple[str | None, str | None]:
    if value is None or not value.strip():
        return None, None
    u = value.strip().lstrip("@")
    if not _USERNAME.match(u):
        raise Invalid(f"bad username '{value}'")
    return u, u.lower()


def clean_gmail(value: str | None) -> tuple[str | None, str | None]:
    """Returns (display, canonical). Canonical drops dots and +tags so one inbox = one record."""
    if value is None or not value.strip():
        return None, None
    g = value.strip().lower()
    if not _GMAIL.match(g):
        raise Invalid(f"not a Gmail address '{value}'")
    local, _ = g.split("@", 1)
    if len(local.replace(".", "").split("+")[0]) < 6:
        raise Invalid(f"not a valid Gmail address '{value}'")
    canonical = local.split("+")[0].replace(".", "") + "@gmail.com"
    return g, canonical


def clean_profile_url(value: str | None, platform: str) -> str | None:
    if value is None or not value.strip():
        return None
    url = value.strip()
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise Invalid(f"bad profile URL '{value}'")
    host = parsed.netloc.lower().split(":")[0]
    allowed = PLATFORMS[platform]
    if allowed and not any(host == d or host.endswith("." + d) for d in allowed):
        raise Invalid(f"profile URL is not on {platform}")
    return url
