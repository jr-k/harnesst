"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";

import { openWorkspaceEvents } from "@/lib/api/workspace-events";
import { inDesktopShell } from "@/lib/desktop";
import { showSystemNotification } from "@/lib/system-notifications";
import { useWorkspaceEventsStore } from "@/stores/workspace-events-store";
import { useWorkspacesStore } from "@/stores/workspaces-store";
import { isWorkspaceInvalidation } from "@/types/workspace-events";

export function WorkspaceEventsProvider({
  children,
}: {
  children: ReactNode;
}) {
  const workspaceId = useWorkspacesStore((state) => state.activeWorkspaceId);
  const router = useRouter();

  useEffect(() => {
    if (workspaceId === null) return;

    const store = useWorkspaceEventsStore.getState();
    store.reset();
    store.setConnection("connecting");
    const source = openWorkspaceEvents();

    source.onopen = () => {
      useWorkspaceEventsStore.getState().setConnection("connected");
    };
    source.onerror = () => {
      useWorkspaceEventsStore.getState().setConnection("disconnected");
    };

    const handleSync = () => {
      useWorkspaceEventsStore.getState().sync();
    };
    const handleInvalidation = (raw: Event) => {
      if (!(raw instanceof MessageEvent)) return;
      try {
        const event: unknown = JSON.parse(String(raw.data));
        if (isWorkspaceInvalidation(event)) {
          useWorkspaceEventsStore.getState().invalidate(event);
        }
      } catch {
        // Ignore malformed events; the next sync reconciles all snapshots.
      }
    };

    const handleNotify = (raw: Event) => {
      if (!(raw instanceof MessageEvent) || !inDesktopShell()) return;
      showSystemNotification(raw, (url) => {
        router.push(url);
      });
    };

    source.addEventListener("sync", handleSync);
    source.addEventListener("invalidate", handleInvalidation);
    source.addEventListener("notify", handleNotify);
    return () => {
      source.removeEventListener("sync", handleSync);
      source.removeEventListener("invalidate", handleInvalidation);
      source.removeEventListener("notify", handleNotify);
      source.close();
      useWorkspaceEventsStore.getState().reset();
    };
  }, [workspaceId, router]);

  return children;
}
