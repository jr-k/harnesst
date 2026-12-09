"""End the turn when the user denies a gated tool call."""

from typing import Annotated, Any

from langchain.agents.middleware import AgentMiddleware, AgentState, hook_config
from langchain_core.messages import ToolMessage
from langgraph.runtime import Runtime


APPROVAL_DENIED_KEY = "approval_denied"

#: `lc_source` HumanInTheLoopMiddleware stamps on the ToolMessage it writes
#: in place of a tool it did not run; `lc_data.decision` names the answer.
_HITL_SOURCE = "hitl_interrupt_decision"


def _last_write(_current: bool, new: bool) -> bool:
    return new


class ApprovalDenialState(AgentState[Any], total=False):
    # Public on purpose: deepagents merges a subagent's changed public keys
    # back into the parent, which is how a denial inside a subagent stops the
    # parent too. The reducer lets parallel `task` calls both report it.
    approval_denied: Annotated[bool, _last_write]


def _denied_in_trailing_results(messages: list) -> bool:
    """Whether the tool results the model is about to read include a deny.

    Only the ToolMessages at the very end count: once a human message follows
    them, the user has moved on and the turn is a new one.
    """
    for message in reversed(messages):
        if not isinstance(message, ToolMessage):
            return False
        kwargs = message.additional_kwargs
        data = kwargs.get("lc_data")
        if (
            kwargs.get("lc_source") == _HITL_SOURCE
            and isinstance(data, dict)
            and data.get("decision") == "reject"
        ):
            return True
    return False


class ApprovalDenialMiddleware(AgentMiddleware[ApprovalDenialState]):
    """Stop the agent loop after a denied approval instead of re-asking.

    HumanInTheLoopMiddleware answers a reject with an error ToolMessage and
    hands control back to the model, which often re-issues the same call: the
    user is asked again and again. A deny here ends the turn once the calls
    approved alongside it have run. A `respond` decision (the user's custom
    answer) is not a deny, so the model goes on with it.

    `root` is the thread's own agent, whose state outlives the turn: it clears
    the flag when a new turn starts. A subagent never clears it, so the value
    it inherits from its parent is the one it reports back.
    """

    state_schema = ApprovalDenialState

    def __init__(self, *, root: bool) -> None:
        super().__init__()
        self.root = root

    def before_agent(
        self, state: ApprovalDenialState, runtime: Runtime[Any]
    ) -> dict[str, Any] | None:
        if self.root and state.get(APPROVAL_DENIED_KEY):
            return {APPROVAL_DENIED_KEY: False}
        return None

    @hook_config(can_jump_to=["end"])
    def before_model(
        self, state: ApprovalDenialState, runtime: Runtime[Any]
    ) -> dict[str, Any] | None:
        if state.get(APPROVAL_DENIED_KEY) or _denied_in_trailing_results(
            state["messages"]
        ):
            return {APPROVAL_DENIED_KEY: True, "jump_to": "end"}
        return None
