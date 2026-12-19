from functools import lru_cache
from pathlib import Path

from pydantic import PostgresDsn
from pydantic_settings import BaseSettings, SettingsConfigDict

# The repo-root .env, shared with docker compose. Real environment variables
# take priority over it; in production there is no file at all.
ROOT_ENV_FILE = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=ROOT_ENV_FILE,
        # .env also holds POSTGRES_* values for docker compose.
        extra="ignore",
        # Keep the URL (and its password) out of validation error messages.
        hide_input_in_errors=True,
    )

    database_url: PostgresDsn


@lru_cache
def get_settings() -> Settings:
    return Settings()
