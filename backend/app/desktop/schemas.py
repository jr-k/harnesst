from app.users.schemas import CurrentUserResponse


class DesktopSessionResponse(CurrentUserResponse):
    # No usable model yet: the shell opens the model onboarding instead of the
    # home page (there is no /setup step to lead there on the desktop).
    needs_model_setup: bool = False
