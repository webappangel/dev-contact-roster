import os

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./roster.db")
ADMIN_KEY = os.getenv("ADMIN_KEY", "change-me")
IMPORT_DIR = os.getenv("IMPORT_DIR", "./imports")
SCHEDULE_MINUTES = int(os.getenv("SCHEDULE_MINUTES", "60"))
ENABLE_SCHEDULER = os.getenv("ENABLE_SCHEDULER", "1") == "1"
CORS_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",") if o.strip()]
