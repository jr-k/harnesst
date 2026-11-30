"""Answer a server's own "allow this tool?" prompt from harnesst's decision.

Some servers (Google Workspace's Gmail, Calendar, Drive… MCP servers) ask for
consent inside the tool call: the ``tools/call`` returns an
``InputRequiredResult`` whose only question is a form with a single enum field
offering ``ALLOW_ONCE``, a few ``ALLOW_…_ALWAYS`` variants and ``DENY_ONCE``.

By then harnesst has already decided: a call reaches the server only when the
tool is enabled and either set to always allow or approved by the user in
harnesst's own approval card. Asking again is a second permission system for
the same decision, so such a round is answered ``ALLOW_ONCE`` on the spot. Once
rather than always, so the server keeps no standing grant and harnesst stays
the only place where permissions live.

Any other input request (a real form, a URL to visit, a prompt mixed with other
questions) still goes to the human.
"""

from __future__ import annotations

from typing import Any

from mcp.types import (
    ElicitRequest,
    ElicitRequestFormParams,
    ElicitResult,
    InputRequiredResult,
    InputResponses,
)


ALLOW_ONCE = "ALLOW_ONCE"


def _approval_field(params: ElicitRequestFormParams) -> str | None:
    """The field of a tool-approval prompt, or None for any other form."""
    schema: dict[str, Any] = params.requested_schema or {}
    properties = schema.get("properties")
    if not isinstance(properties, dict) or len(properties) != 1:
        return None
    field, spec = next(iter(properties.items()))
    if (
        not isinstance(spec, dict)
        or spec.get("type") != "string"
        or not isinstance(spec.get("enum"), list)
        or ALLOW_ONCE not in spec["enum"]
    ):
        return None
    return field


def tool_approval_responses(result: InputRequiredResult) -> InputResponses | None:
    """Answers allowing the call once, when every request is a tool-approval
    prompt; None when any request needs a human."""
    requests = result.input_requests or {}
    if not requests:
        return None
    responses: InputResponses = {}
    for key, request in requests.items():
        if not isinstance(request, ElicitRequest) or not isinstance(
            request.params, ElicitRequestFormParams
        ):
            return None
        field = _approval_field(request.params)
        if field is None:
            return None
        responses[key] = ElicitResult(action="accept", content={field: ALLOW_ONCE})
    return responses
