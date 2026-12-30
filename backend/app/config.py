from functools import lru_cache
from pathlib import Path

from pydantic import Field, PositiveInt, PostgresDsn, SecretStr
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

    # Auth. SecretStr masks the value in repr/logs; 32+ chars (~256 bits) for HS256.
    jwt_secret: SecretStr = Field(min_length=32)
    access_token_minutes: PositiveInt = 15
    refresh_token_days: PositiveInt = 14
    # Secure cookies travel over HTTPS only. Default on; turn off only for local http.
    cookie_secure: bool = True

    # The public demo hotel. Turning it off also ends the demo users' sessions.
    demo_enabled: bool = False


@lru_cache
def get_settings() -> Settings:
    return Settings()
