import os
import tempfile
from pathlib import Path

_tmp = tempfile.mkdtemp()
# Set TEST_DATABASE_URL to run against PostgreSQL; tables are dropped and recreated.
os.environ["DATABASE_URL"] = os.getenv("TEST_DATABASE_URL", f"sqlite:///{_tmp}/test.db")
os.environ["ADMIN_KEY"] = "test-key"
os.environ["ENABLE_SCHEDULER"] = "0"
os.environ["IMPORT_DIR"] = f"{_tmp}/imports"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

H = {"X-Admin-Key": "test-key"}


@pytest.fixture(scope="module")
def client():
    from app.db import Base, engine
    Base.metadata.drop_all(engine)
    with TestClient(app) as c:
        yield c


def signup(client, **kw):
    body = {"username": "jane_dev", "gmail": "jane.developer@gmail.com", "platform": "upwork",
            "profile_url": "https://www.upwork.com/freelancers/~01abc", "consent": True}
    body.update(kw)
    return client.post("/api/signup", json=body)


def test_admin_routes_need_key(client):
    assert client.get("/api/stats").status_code == 401
    assert client.get("/api/stats", headers={"X-Admin-Key": "wrong"}).status_code == 401


def test_signup_requires_consent(client):
    assert signup(client, consent=False).status_code == 400


def test_signup_and_duplicates(client):
    assert signup(client).json() == {"status": "added"}
    # same inbox written differently (dots / +tag / case) is a duplicate
    assert signup(client, username="other1", gmail="Jane.Developer+x@gmail.com").json()["status"] == "duplicate"
    # same username on the same platform is a duplicate
    assert signup(client, gmail="someone.else@gmail.com", username="JANE_DEV").json()["status"] == "duplicate"


def test_rejects_non_gmail_and_wrong_domain(client):
    assert signup(client, username="bob_x", gmail="bob@yahoo.com").status_code == 422
    assert signup(client, username="bob_y", gmail="bobby.dev@gmail.com",
                  profile_url="https://evil.example.com/upwork.com").status_code == 422


def test_csv_import_and_exports(client, tmp_path):
    csv_text = (
        "username,gmail,platform,profile_url,consent\n"
        "alpha_dev,alpha.coder@gmail.com,fiverr,https://www.fiverr.com/alpha_dev,yes\n"
        "beta_dev,,guru,,yes\n"
        ",gamma.builder@gmail.com,contra,,yes\n"
        "bad,notgmail@outlook.com,fiverr,,yes\n"
        "alpha_dev,,fiverr,,yes\n"
        ",,fiverr,,yes\n"
    )
    r = client.post("/api/import", headers=H, files={"file": ("a.csv", csv_text, "text/csv")}).json()
    assert (r["added"], r["duplicates"], r["rejected"]) == (3, 1, 2)

    s = client.get("/api/stats", headers=H).json()
    assert s["total"] == 4 and s["gmails"] == 3 and s["usernames"] == 3

    csv_out = client.get("/api/export.csv", headers=H)
    assert csv_out.status_code == 200 and "alpha.coder@gmail.com" in csv_out.text
    xlsx = client.get("/api/export.xlsx", headers=H)
    assert xlsx.content[:2] == b"PK"


def test_scheduled_run_imports_dropped_files(client):
    inbox = Path(os.environ["IMPORT_DIR"])
    inbox.mkdir(parents=True, exist_ok=True)
    (inbox / "feed.csv").write_text("username,platform\ndelta_dev,workana\n", encoding="utf-8")
    r = client.post("/api/runs", headers=H).json()
    assert r["kind"] == "scheduled" and r["added"] == 1
    assert not (inbox / "feed.csv").exists()
    kinds = [h["kind"] for h in client.get("/api/history", headers=H).json()]
    assert "scheduled" in kinds and "import" in kinds and "signup" in kinds
    hist = client.get("/api/history", headers=H).json()
    assert all(h["started_at"] <= h["finished_at"] for h in hist)


def test_optout_removes_record(client):
    assert client.post("/api/optout", json={"gmail": "janedeveloper@gmail.com"}).json()["removed"] == 1
    items = client.get("/api/contacts", headers=H, params={"q": "jane"}).json()["items"]
    assert items == []
