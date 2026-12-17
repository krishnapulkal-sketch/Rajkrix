import jwt
from typing import Optional
from fastapi import Header, HTTPException, status, Depends
from apps.api.app.core.config import settings

def get_current_user_id(
    authorization: Optional[str] = Header(None),
    x_dev_user_id: Optional[str] = Header(None)
) -> str:
    """
    Extracts and verifies the tenant/user UUID from the Supabase JWT Bearer token.
    In development mode, falls back to X-Dev-User-Id if provided for testing.
    """
    if authorization and authorization.startswith("Bearer "):
        token = authorization.split(" ")[1]
        try:
            # Check JWT header algorithm to support both HS256 (dev/legacy) and Supabase JWKS (ES256/RS256)
            header = jwt.get_unverified_header(token)
            alg = header.get("alg", "HS256")
            decode_kwargs = {
                "options": {"verify_aud": bool(settings.SUPABASE_JWT_AUDIENCE)},
            }
            if settings.SUPABASE_JWT_AUDIENCE:
                decode_kwargs["audience"] = settings.SUPABASE_JWT_AUDIENCE

            if alg != "HS256" and settings.SUPABASE_JWKS_URL:
                jwk_client = jwt.PyJWKClient(settings.SUPABASE_JWKS_URL)
                signing_key = jwk_client.get_signing_key_from_jwt(token).key
                payload = jwt.decode(
                    token,
                    signing_key,
                    algorithms=[alg],
                    **decode_kwargs,
                )
            else:
                payload = jwt.decode(
                    token,
                    settings.SUPABASE_JWT_SECRET,
                    algorithms=["HS256"],
                    **decode_kwargs,
                )
            sub = payload.get("sub")
            if not sub:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Invalid token claims: missing sub"
                )
            return sub
        except jwt.PyJWTError as e:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=f"JWT validation failed: {str(e)}"
            )

    # In development mode, allow dev user header for testing
    if settings.APP_ENV == "development" and x_dev_user_id:
        return x_dev_user_id

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Missing or invalid Authorization header"
    )

def create_access_token(payload: dict) -> str:
    """
    Helper to generate a signed Supabase JWT token for testing and tenant authentication.
    """
    claims = dict(payload)
    if settings.SUPABASE_JWT_AUDIENCE and "aud" not in claims:
        claims["aud"] = settings.SUPABASE_JWT_AUDIENCE
    return jwt.encode(claims, settings.SUPABASE_JWT_SECRET, algorithm="HS256")
