from enum import Enum


class WorkspaceEventKind(str, Enum):
    agents = "agents"
    projects = "projects"
    codebases = "codebases"
    triggers = "triggers"
    mcp_servers = "mcp_servers"
    skills = "skills"
    threads = "threads"
    runs = "runs"
    prompt_queue = "prompt_queue"
    trigger_history = "trigger_history"
    notifications = "notifications"
    # Not an invalidation: carries the content of a system notification, shown
    # by the desktop app (browsers get it through Web Push instead).
    system_notification = "system_notification"
