from secrets import compare_digest
from typing import Annotated

from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from rippleops.config import get_settings

bearer = HTTPBearer(auto_error=False)


def require_admin(credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]) -> None:
    settings = get_settings()
    if settings.mode == "demo":
        raise HTTPException(403, "Administrative operations are disabled in demo mode.")
    if settings.admin_token is None:
        if settings.allow_unauthenticated_admin:
            return
        raise HTTPException(403, "Administrative operations are disabled.")
    supplied = credentials.credentials if credentials else ""
    if not compare_digest(supplied.encode("utf-8"), settings.admin_token.get_secret_value().encode("ascii")):
        raise HTTPException(401, "Valid administrative credentials are required.",
                            headers={"WWW-Authenticate": "Bearer"})
