from uuid import UUID

from pydantic import BaseModel, Field


class InstanceAppearanceResponse(BaseModel):
    app_name: str
    logo_revision: UUID | None = None
    notification_badge_revision: UUID | None = None


class InstanceAppearancePatch(BaseModel):
    app_name: str = Field(
        max_length=50,
        description="Leave empty to restore the default application name.",
    )
