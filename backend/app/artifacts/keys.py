"""Where `present_files` puts its artifact descriptors on a ToolMessage."""

from typing import Any


ARTIFACTS_KEY = "harnesst_artifacts"
# Tool messages checkpointed before the rename to harnesst carry this key.
LEGACY_ARTIFACTS_KEY = "auxilia_artifacts"


def artifact_descriptors(artifact: Any) -> Any:
    if not isinstance(artifact, dict):
        return None
    return artifact.get(ARTIFACTS_KEY) or artifact.get(LEGACY_ARTIFACTS_KEY)
