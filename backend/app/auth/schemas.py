from pydantic import BaseModel, EmailStr, Field


class SignupRequest(BaseModel):
    """Request body for user signup (used for setup)."""

    email: EmailStr
    password: str = Field(min_length=8)
    name: str | None = None


class SigninRequest(BaseModel):
    """Request body for user signin."""

    email: EmailStr
    password: str
    remember_me: bool = False


class TwoFactorSigninResponse(BaseModel):
    two_factor_required: bool = True


class TwoFactorSigninVerifyRequest(BaseModel):
    code: str


class AuthProvidersResponse(BaseModel):
    """Response for available auth providers."""

    password: bool = True
    password_reset: bool = False
    google: bool = False
    oidc: bool = False
    oidc_name: str | None = None
    setup_required: bool = False


class AuthMessageResponse(BaseModel):
    """Generic auth message response."""

    message: str


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str = Field(min_length=32, max_length=512)
    password: str = Field(min_length=8)


class SetupStatusResponse(BaseModel):
    """Response for setup status check."""

    setup_required: bool


class InviteInfoResponse(BaseModel):
    """Response for invite token info."""

    email: str
    role: str
    workspace_name: str
    password_enabled: bool
    google_enabled: bool
    oidc_enabled: bool
    oidc_name: str | None = None


class InviteAcceptRequest(BaseModel):
    """Request body for accepting an invite with password."""

    token: str
    password: str = Field(min_length=8)
    first_name: str = Field(min_length=1, max_length=100)
    last_name: str = Field(min_length=1, max_length=100)


class OIDCAuthenticationResponse(BaseModel):
    enabled: bool
    is_configured: bool
    display_name: str | None = None
    issuer: str | None = None
    scopes: str
    allow_unverified_email: bool
    client_id_last4: str | None = None
    callback_url: str


class WorkspaceAuthenticationResponse(BaseModel):
    """Google fields sit at the top level; the OpenID Connect provider is nested."""

    enabled: bool
    is_configured: bool
    sso_exclusive: bool
    enforce_two_factor: bool
    client_id_last4: str | None = None
    client_id_length: int | None = None
    callback_url: str
    oidc: OIDCAuthenticationResponse


class OIDCAuthenticationUpdate(BaseModel):
    """Generic OpenID Connect provider (Authentik, Zitadel, Keycloak…)."""

    enabled: bool | None = None
    display_name: str | None = Field(
        default=None,
        max_length=80,
        description="Label of the sign-in button, e.g. 'Authentik'.",
    )
    issuer: str | None = Field(
        default=None,
        max_length=2048,
        description=(
            "Issuer URL, or its /.well-known/openid-configuration URL. "
            "Validated against the provider's discovery document."
        ),
    )
    scopes: str | None = Field(
        default=None,
        max_length=1024,
        description="Space-separated scopes, must include openid. Empty resets "
        "to 'openid email profile'.",
    )
    allow_unverified_email: bool | None = Field(
        default=None,
        description="Accept emails the provider does not mark as verified.",
    )
    client_id: str | None = Field(default=None, max_length=2048)
    client_secret: str | None = Field(default=None, max_length=4096)


class WorkspaceAuthenticationUpdate(BaseModel):
    enabled: bool | None = Field(default=None, description="Enable Google sign-in.")
    sso_exclusive: bool | None = Field(
        default=None,
        description="Turn password sign-in off while an SSO provider is active.",
    )
    enforce_two_factor: bool | None = None
    client_id: str | None = Field(
        default=None, max_length=2048, description="Google OAuth client ID."
    )
    client_secret: str | None = Field(
        default=None, max_length=4096, description="Google OAuth client secret."
    )
    oidc: OIDCAuthenticationUpdate | None = None
