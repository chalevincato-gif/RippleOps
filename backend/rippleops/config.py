from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="RIPPLEOPS_", env_file=".env", extra="ignore",
                                      hide_input_in_errors=True)

    database_url: str | None = None
    mode: Literal["development", "demo"] = "development"
    admin_token: SecretStr | None = None
    allow_unauthenticated_admin: bool = False
    cors_origins: list[str] = Field(default_factory=list)
    database_connect_timeout: int = Field(default=5, ge=1, le=60)
    database_statement_timeout_ms: int = Field(default=15_000, ge=100, le=120_000)

    @field_validator("admin_token", mode="before")
    @classmethod
    def empty_token(cls, token):
        return None if token == "" else token

    @field_validator("admin_token")
    @classmethod
    def validate_token(cls, token):
        if token and (not token.get_secret_value().strip() or not token.get_secret_value().isascii()
                      or any(char.isspace() for char in token.get_secret_value())):
            raise ValueError("Admin token must be nonempty ASCII with no whitespace.")
        return token

    @field_validator("cors_origins")
    @classmethod
    def validate_origins(cls, origins):
        from urllib.parse import urlsplit

        for origin in origins:
            parts = urlsplit(origin)
            if (parts.scheme not in {"http", "https"} or not parts.hostname or parts.username
                    or parts.path or parts.query or parts.fragment or "*" in origin):
                raise ValueError("CORS origins must be explicit HTTP or HTTPS origins.")
        return origins


@lru_cache
def get_settings() -> Settings:
    return Settings()
