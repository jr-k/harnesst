"""Tests for the Slack thread context handed to the agent."""

import app.integrations.slack.handlers as handlers_mod


SENTRY_ALERT = {
    "ts": "100.0",
    "bot_id": "B_SENTRY",
    "subtype": "bot_message",
    "username": "Autofix Sentry",
    "text": "*Autofix Sentry* CONTENTSTUDIO-34G: Maintenance (503)",
}


def test_transcript_keeps_integration_messages():
    """A thread started by an integration must reach the agent: the alert is
    usually the whole subject of the request."""
    transcript = handlers_mod._format_slack_transcript(
        [SENTRY_ALERT, {"ts": "101.0", "user": "U1", "text": "look at this"}]
    )

    assert transcript == (
        "[Side-channel bot Autofix Sentry]\n"
        "*Autofix Sentry* CONTENTSTUDIO-34G: Maintenance (503)\n\n"
        "[Side-channel user U1]\nlook at this"
    )


def test_transcript_labels_bots_with_their_profile_name():
    transcript = handlers_mod._format_slack_transcript(
        [
            {
                "ts": "1.0",
                "user": "U_BOT",
                "bot_id": "B1",
                "bot_profile": {"name": "n8n"},
                "text": "daily report",
            }
        ]
    )

    assert transcript == "[Side-channel bot n8n]\ndaily report"


def test_transcript_drops_the_agent_own_replies():
    """The agent's replies are already in the conversation history."""
    transcript = handlers_mod._format_slack_transcript(
        [
            SENTRY_ALERT,
            {"ts": "102.0", "user": "U_SELF", "bot_id": "B_SELF", "text": "done"},
            {"ts": "103.0", "user": "U1", "text": "thanks"},
        ],
        excluded_user_id="U_SELF",
    )

    assert transcript is not None
    assert "done" not in transcript
    assert "Autofix Sentry" in transcript
    assert "[Side-channel user U1]\nthanks" in transcript


def test_transcript_skips_every_bot_when_asked():
    """Fallback when the agent's own Slack identity is unknown."""
    transcript = handlers_mod._format_slack_transcript(
        [SENTRY_ALERT, {"ts": "101.0", "user": "U1", "text": "hi"}],
        skip_bots=True,
    )

    assert transcript == "[Side-channel user U1]\nhi"


def test_transcript_reads_attachments_when_text_is_empty():
    transcript = handlers_mod._format_slack_transcript(
        [
            {
                "ts": "1.0",
                "bot_id": "B1",
                "subtype": "bot_message",
                "username": "Alerts",
                "text": "",
                "attachments": [
                    {"pretext": "New issue", "text": "ServerException (503)"},
                    {"fallback": "Open in Sentry"},
                ],
            }
        ]
    )

    assert transcript == (
        "[Side-channel bot Alerts]\nNew issue\nServerException (503)\nOpen in Sentry"
    )


def test_transcript_ignores_empty_and_duplicate_messages():
    assert (
        handlers_mod._format_slack_transcript(
            [
                {"ts": "1.0", "user": "U1", "text": "   "},
                {"ts": "2.0", "text": "no author"},
                {"user": "U1", "text": "no ts"},
            ]
        )
        is None
    )
    transcript = handlers_mod._format_slack_transcript(
        [
            {"ts": "1.0", "user": "U1", "text": "once"},
            {"ts": "1.0", "user": "U1", "text": "once"},
        ]
    )
    assert transcript == "[Side-channel user U1]\nonce"


class _RepliesClient:
    def __init__(self, messages):
        self.messages = messages
        self.requests: list[dict] = []

    async def conversations_replies(self, **kwargs):
        self.requests.append(kwargs)
        return {"messages": self.messages, "response_metadata": {}}


async def test_thread_context_includes_an_integration_root_message():
    """Regression: a reply under a Sentry alert reached the agent with an
    empty side-channel context."""
    client = _RepliesClient(
        [SENTRY_ALERT, {"ts": "105.0", "user": "U1", "text": "fix it"}]
    )

    context = await handlers_mod._load_slack_thread_context(
        client,
        channel_id="C1",
        thread_ts="100.0",
        current_ts="105.0",
    )

    assert context.loaded is True
    assert context.transcript == (
        "[Side-channel bot Autofix Sentry]\n"
        "*Autofix Sentry* CONTENTSTUDIO-34G: Maintenance (503)"
    )


async def test_thread_context_drops_own_replies_on_follow_up_turns():
    client = _RepliesClient(
        [
            {"ts": "103.0", "user": "U_SELF", "bot_id": "B_SELF", "text": "answer"},
            {"ts": "104.0", "user": "U2", "text": "a colleague's note"},
        ]
    )

    context = await handlers_mod._load_slack_thread_context(
        client,
        channel_id="C1",
        thread_ts="100.0",
        current_ts="105.0",
        oldest_ts="102.0",
        excluded_user_id="U_SELF",
    )

    assert client.requests[0]["oldest"] == "102.0"
    assert context.transcript == "[Side-channel user U2]\na colleague's note"
