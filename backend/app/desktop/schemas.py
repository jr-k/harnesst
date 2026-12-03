from sqlmodel import Field, SQLModel

from app.users.schemas import CurrentUserResponse


class DesktopSessionResponse(CurrentUserResponse):
    # No usable model yet: the shell opens the model onboarding instead of the
    # home page (there is no /setup step to lead there on the desktop).
    needs_model_setup: bool = False


class SudoStatus(SQLModel):
    # False on Windows, or where sudo is not installed.
    supported: bool
    saved: bool
    auto_approve: bool


class SudoPassword(SQLModel):
    password: str = Field(min_length=1, max_length=1024)


class SudoPasswordSave(SudoPassword):
    # Set together from an approval card's "Always approve".
    auto_approve: bool | None = None


class SudoAutoApprove(SQLModel):
    auto_approve: bool
