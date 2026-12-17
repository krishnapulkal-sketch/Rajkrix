from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict
from pydantic import Field
from typing import Optional

_ROOT_ENV = Path(__file__).resolve().parents[4] / ".env"

class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", str(_ROOT_ENV)),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_ENV: str = "development"
    APP_BASE_URL: str = "http://localhost:3000"
    API_BASE_URL: str = "http://localhost:8000"

    # Database
    DATABASE_URL: str = "postgresql://postgres:postgres@localhost:5432/postgres"

    # Supabase Auth
    SUPABASE_URL: str = "http://localhost:54321"
    SUPABASE_ANON_KEY: str = "anon-key"
    SUPABASE_SERVICE_ROLE_KEY: Optional[str] = None
    SUPABASE_JWT_SECRET: str = "secret"
    SUPABASE_JWT_AUDIENCE: Optional[str] = None
    SUPABASE_JWKS_URL: Optional[str] = None
    SUPABASE_PROJECT_REF: str = ""

    # Google OAuth
    GOOGLE_CLIENT_ID: Optional[str] = None
    GOOGLE_CLIENT_SECRET: Optional[str] = None
    GOOGLE_CLIENT_SECRET_FILE: Optional[str] = None

    # Supabase Storage / Object Storage
    OBJECT_STORAGE_ENDPOINT: str = "http://localhost:54321/storage/v1"
    OBJECT_STORAGE_BUCKET: str = "meeting-documents"
    OBJECT_STORAGE_ACCESS_KEY: Optional[str] = None
    OBJECT_STORAGE_SECRET_KEY: Optional[str] = None

    # LLM Provider
    GROQ_API_KEY: Optional[str] = None
    GROQ_MODEL: str = "openai/gpt-oss-20b"

    # Fallback LLM Provider
    FALLBACK_LLM_PROVIDER: Optional[str] = None
    FALLBACK_LLM_API_KEY: Optional[str] = None
    FALLBACK_LLM_MODEL: Optional[str] = None

    # Hindsight Memory Service
    HINDSIGHT_ENABLED: bool = False
    HINDSIGHT_BASE_URL: str = "https://api.hindsight.vectorize.io"
    HINDSIGHT_API_KEY: Optional[str] = None
    HINDSIGHT_TIMEOUT_SECONDS: int = 10
    HINDSIGHT_MAX_RECALL_ITEMS: int = 8
    HINDSIGHT_MAX_CONTEXT_TOKENS: int = 2000

    # OpenClaw Attendance & Reconnaissance
    OPENCLAW_ENABLED: bool = False
    OPENCLAW_BASE_URL: str = "http://openclaw.internal:18789"
    OPENCLAW_SERVICE_TOKEN: str = ""
    OPENCLAW_TIMEOUT_SECONDS: int = 15
    OPENCLAW_WEBHOOK_SECRET: Optional[str] = None

    # Email Notifications (Optional)
    EMAIL_PROVIDER_API_KEY: Optional[str] = None
    EMAIL_FROM_ADDRESS: Optional[str] = None

    # Cost Enforcement
    MONTHLY_LLM_BUDGET: float = 25.00

settings = Settings()
