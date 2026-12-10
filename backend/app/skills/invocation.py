"""Skills a user invokes in a message, with the composer's `/` menu.

The message carries them in ``additional_kwargs.skills`` (``{"id", "name"}``
each). An invoked skill joins the run's skill set even when the agent does
not have it, and its SKILL.md reaches the model as a host notice ahead of
the message: the model applies it instead of deciding whether to read it.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Sequence
from uuid import UUID

from langchain_core.messages import BaseMessage
from sqlalchemy.ext.asyncio import AsyncSession

from app.skills.middleware import SKILLS_ROOT
from app.skills.repository import SkillRepository
from app.skills.schemas import SkillBundle
from app.users.models import UserDB
from app.visibility import ResourceVisibility, is_resource_visible


MAX_INVOKED_SKILLS = 5
SKILLS_NOTICE_KIND = "skills_invoked"


def message_invoked_skills(message: object) -> list[dict]:
    """The ``{"id", "name"}`` entries a human message invokes, as stored."""
    if isinstance(message, BaseMessage):
        if message.type != "human":
            return []
        kwargs: object = message.additional_kwargs
    elif isinstance(message, dict):
        if message.get("type", message.get("role")) not in ("human", "user"):
            return []
        kwargs = message.get("additional_kwargs")
    else:
        return []
    skills = kwargs.get("skills") if isinstance(kwargs, dict) else None
    if not isinstance(skills, list):
        return []
    return [item for item in skills if isinstance(item, dict)]


def invoked_skill_ids(messages: object) -> list[UUID]:
    """The skills the human messages of ``messages`` invoke, in order, once each."""
    if not isinstance(messages, list):
        return []
    ids: dict[UUID, None] = {}
    for message in messages:
        for item in message_invoked_skills(message):
            try:
                ids[UUID(str(item.get("id")))] = None
            except ValueError:
                continue
    return list(ids)[:MAX_INVOKED_SKILLS]


def skills_still_named(skills: list, text: str) -> list:
    """The entries whose ``/name`` is still written in ``text``: editing a
    queued prompt can delete the invocation along with its words."""
    return [
        item
        for item in skills
        if isinstance(item, dict)
        and isinstance(item.get("name"), str)
        and re.search(rf"(?:^|\s)/{re.escape(item['name'])}(?![\w-])", text)
    ]


async def resolve_invoked_skills(
    db: AsyncSession,
    workspace_id: UUID,
    user: UserDB,
    skill_ids: Sequence[UUID],
) -> list[SkillBundle]:
    """The invoked skills ``user`` can see, as bundles, in invocation order.
    A skill deleted or hidden since the message was written is dropped."""
    if not skill_ids:
        return []
    repository = SkillRepository(db, workspace_id)
    rows = {row.id: row for row in await repository.list_by_ids(skill_ids)}
    team_ids = await repository.list_team_ids_for_skills(
        [row.id for row in rows.values() if row.visibility == ResourceVisibility.teams]
    )
    return [
        rows[skill_id].to_bundle()
        for skill_id in skill_ids
        if skill_id in rows
        and is_resource_visible(
            visibility=rows[skill_id].visibility,
            owner_id=rows[skill_id].owner_id,
            team_ids=set(team_ids.get(skill_id, [])),
            user=user,
        )
    ]


def with_invoked_skills(
    bundles: Iterable[SkillBundle], invoked: Iterable[SkillBundle]
) -> list[SkillBundle]:
    """The run's skill set plus the invoked skills. An invoked skill replaces
    one of the same name: the model reaches a skill's files by its name."""
    by_name = {bundle.name: bundle for bundle in bundles}
    for bundle in invoked:
        by_name[bundle.name] = bundle
    return sorted(by_name.values(), key=lambda bundle: bundle.name)


def invoked_skills_notice(bundles: Sequence[SkillBundle], *, files: bool) -> str:
    """The host notice that hands the model the invoked skills' SKILL.md."""
    names = ", ".join(f"`{bundle.name}`" for bundle in bundles)
    several = len(bundles) > 1
    sections = []
    for bundle in bundles:
        location = (
            f"\n\nIts files are under `{SKILLS_ROOT}/{bundle.name}/`." if files else ""
        )
        sections.append(f"## Skill `{bundle.name}`{location}\n\n{bundle.content}")
    return (
        f"[Host notice] The user invoked the skill{'s' if several else ''} "
        f"{names} for the message that follows. Apply "
        f"{'them' if several else 'it'} to that message. "
        f"The SKILL.md{' files are' if several else ' is'} below, so there is "
        "no need to read it again.\n\n" + "\n\n".join(sections)
    )
