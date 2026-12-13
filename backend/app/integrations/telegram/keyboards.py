from app.i18n import translate


def approval_keyboard(
    token: str, language: str | None
) -> dict[str, list[list[dict[str, str]]]]:
    return {
        "inline_keyboard": [
            [
                {
                    "text": translate(language, "Approve"),
                    "callback_data": f"th:{token}:a",
                },
                {
                    "text": translate(language, "Reject"),
                    "callback_data": f"th:{token}:r",
                },
            ]
        ]
    }
