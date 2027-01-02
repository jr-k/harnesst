"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, ShieldAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { getApiErrorMessage } from "@/lib/api/errors";
import {
  computerServerName,
  computerSudoApi,
} from "@/lib/api/resources/computers";
import {
  type SudoApi,
  type SudoStatus,
  desktopSudoApi,
} from "@/lib/api/resources/desktop";
import { isDesktop } from "@/lib/desktop";
import {
  type ElicitationInterrupt,
  type ElicitationResponse,
  getToolMetadata,
} from "@/lib/transcript";
import { useComputersStore } from "@/stores/computers-store";

/** Field the Computer server's sudo question carries (`app/desktop/elevation.py`). */
const SUDO_FIELD = "always_approve_sudo";
const SAVE_HINT_SEEN_KEY = "harnesst:sudo-save-hint-seen";

export function isSudoApproval(interrupt: ElicitationInterrupt): boolean {
  const [request] = interrupt.requests;
  return (
    interrupt.requests.length === 1 &&
    request.mode === "form" &&
    Object.keys(request.requested_schema.properties ?? {}).join() === SUDO_FIELD
  );
}

type Choice = "approve" | "always" | "deny";

/** The computer running the command: the desktop app's own, or the
 * connected computer whose Computer server the tool belongs to, the online
 * one when several share its name. Undefined while the computers load, null
 * when it is not among them. */
function useSudoApi(toolName: string): SudoApi | null | undefined {
  const computers = useComputersStore((state) => state.computers);
  const initialized = useComputersStore((state) => state.isInitialized);
  return useMemo(() => {
    if (isDesktop) return desktopSudoApi;
    if (!initialized) return undefined;
    const names = computers
      .map(computerServerName)
      .sort((a, b) => b.length - a.length);
    const { serverName } = getToolMetadata(toolName, names);
    const matches = computers.filter(
      (candidate) => computerServerName(candidate) === serverName,
    );
    const computer = matches.find(({ online }) => online) ?? matches.at(0);
    return computer ? computerSudoApi(computer.id) : null;
  }, [computers, initialized, toolName]);
}

/** Approve once, always approve or deny sudo for one command. Without a saved
 * password it asks for one; the password goes to the desktop API, never into
 * the answer recorded in the conversation. */
export function SudoApprovalCard({
  interrupt,
  toolName,
  interruptId,
  respond,
  disabled = false,
}: {
  interrupt: ElicitationInterrupt;
  /** The paused call's name in the run, which names its computer. */
  toolName: string;
  interruptId: string;
  respond: (
    response: ElicitationResponse,
    interruptId: string | null,
  ) => Promise<void>;
  disabled?: boolean;
}) {
  const t = useTranslations("chat.sudo");
  const request = interrupt.requests[0];
  const sudoApi = useSudoApi(toolName);
  const [status, setStatus] = useState<SudoStatus | null>(null);
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState<Choice | null>(null);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSaveHint] = useState(
    () =>
      typeof window !== "undefined" &&
      window.localStorage.getItem(SAVE_HINT_SEEN_KEY) === null,
  );

  const loadStatus = useCallback(() => {
    if (sudoApi === null) setError(t("notConnectedHint"));
    if (!sudoApi) return;
    sudoApi
      .getStatus()
      .then((loaded) => {
        setStatus(loaded);
        setError(null);
      })
      .catch((caught: unknown) => {
        setError(getApiErrorMessage(caught, t("loadError")));
      });
  }, [sudoApi, t]);
  useEffect(loadStatus, [loadStatus]);

  // The computers may have been listed before this one connected.
  const refreshComputers = useComputersStore((state) => state.refreshComputers);
  const refresh = useCallback(() => {
    if (isDesktop) return;
    refreshComputers().catch((caught: unknown) => {
      setError(getApiErrorMessage(caught, t("loadError")));
    });
  }, [refreshComputers, t]);
  useEffect(refresh, [refresh]);

  // Try again when the user comes back from opening the app.
  const unknown = status === null;
  useEffect(() => {
    if (!unknown) return;
    const retry = () => {
      refresh();
      loadStatus();
    };
    window.addEventListener("focus", retry);
    return () => {
      window.removeEventListener("focus", retry);
    };
  }, [unknown, refresh, loadStatus]);

  const needsPassword = status !== null && !status.saved;

  useEffect(() => {
    if (needsPassword && showSaveHint) {
      window.localStorage.setItem(SAVE_HINT_SEEN_KEY, "1");
    }
  }, [needsPassword, showSaveHint]);

  const choose = async (choice: Choice) => {
    if (disabled || pending || sent) return;
    setPending(choice);
    setError(null);
    try {
      if (choice === "deny") {
        await respond(
          { responses: { [request.key]: { action: "decline" } } },
          interruptId,
        );
      } else {
        const always = choice === "always";
        if (!sudoApi) throw new Error(t("notConnected"));
        if (needsPassword) {
          if (always) await sudoApi.savePassword(password, true);
          else await sudoApi.givePasswordOnce(password);
        } else if (always) {
          await sudoApi.setAutoApprove(true);
        }
        await respond(
          {
            responses: {
              [request.key]: {
                action: "accept",
                content: { [SUDO_FIELD]: always },
              },
            },
          },
          interruptId,
        );
      }
      setSent(true);
    } catch (caught) {
      setError(getApiErrorMessage(caught, t("sendError")));
    } finally {
      setPending(null);
    }
  };

  const busy = disabled || pending !== null || sent;
  const off = busy || status === null;
  const missingPassword = needsPassword && password.length === 0;

  return (
    <form
      className="my-3 max-w-md space-y-3 rounded-lg border border-input bg-card p-3"
      onSubmit={(event) => {
        event.preventDefault();
        void choose("approve");
      }}
    >
      <div className="flex items-start gap-2">
        <ShieldAlert className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <div className="space-y-1">
          <p className="text-sm font-medium">{request.message}</p>
          <p className="text-xs text-muted-foreground">
            {needsPassword
              ? t("enterPassword")
              : status?.saved
                ? t("savedPassword")
                : !error && t("checking")}
          </p>
        </div>
      </div>
      {needsPassword && (
        <div className="space-y-1.5">
          <Input
            type="password"
            autoComplete="current-password"
            aria-label={t("passwordLabel")}
            placeholder={t("passwordLabel")}
            value={password}
            disabled={off}
            onChange={(event) => {
              setPassword(event.target.value);
            }}
          />
          {showSaveHint && (
            <p className="text-xs text-muted-foreground">
              {t("saveHint")}
            </p>
          )}
        </div>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          disabled={off || missingPassword}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending === "approve" && <Loader2 className="size-3 animate-spin" />}
          {t("approve")}
        </button>
        <button
          type="button"
          disabled={off || missingPassword}
          onClick={() => {
            void choose("always");
          }}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-input bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-border-hover disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending === "always" && <Loader2 className="size-3 animate-spin" />}
          {t("alwaysApprove")}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            void choose("deny");
          }}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending === "deny" && <Loader2 className="size-3 animate-spin" />}
          {t("deny")}
        </button>
      </div>
    </form>
  );
}
