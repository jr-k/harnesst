"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, ShieldAlert } from "lucide-react";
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
 * connected computer whose Computer server the tool belongs to. Undefined
 * while the computers load, null when it is not among them. */
function useSudoApi(toolName: string): SudoApi | null | undefined {
  const computers = useComputersStore((state) => state.computers);
  const initialized = useComputersStore((state) => state.isInitialized);
  const fetchComputers = useComputersStore((state) => state.fetchComputers);
  useEffect(() => {
    fetchComputers().catch(() => undefined);
  }, [fetchComputers]);
  return useMemo(() => {
    if (isDesktop) return desktopSudoApi;
    if (!initialized) return undefined;
    const names = computers.map(computerServerName);
    const { serverName } = getToolMetadata(toolName, names);
    const computer = computers.find(
      (candidate) => computerServerName(candidate) === serverName,
    );
    return computer ? computerSudoApi(computer.id) : null;
  }, [computers, initialized, toolName]);
}

/** Approve once, always approve or deny sudo for one command. Without a saved
 * password it asks for one; the password goes to the desktop API, never into
 * the answer recorded in the conversation. */
export function SudoApprovalCard({
  interrupt,
  interruptId,
  respond,
  disabled = false,
}: {
  interrupt: ElicitationInterrupt;
  interruptId: string;
  respond: (
    response: ElicitationResponse,
    interruptId: string | null,
  ) => Promise<void>;
  disabled?: boolean;
}) {
  const request = interrupt.requests[0];
  const sudoApi = useSudoApi(interrupt.tool_name);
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

  useEffect(() => {
    if (sudoApi === null) {
      setError(
        "This computer is not connected. Open the Harnesst app on it, then try again.",
      );
    }
    if (!sudoApi) return;
    setError(null);
    sudoApi
      .getStatus()
      .then(setStatus)
      .catch((caught: unknown) => {
        setError(
          getApiErrorMessage(caught, "Could not load the sudo settings."),
        );
      });
  }, [sudoApi]);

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
        if (!sudoApi) throw new Error("This computer is not connected.");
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
      setError(getApiErrorMessage(caught, "The answer could not be sent."));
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
              ? "Enter the password of this computer's session to let this command use sudo."
              : status?.saved
                ? "The saved session password answers sudo for this command."
                : "Checking the sudo settings…"}
          </p>
        </div>
      </div>
      {needsPassword && (
        <div className="space-y-1.5">
          <Input
            type="password"
            autoComplete="current-password"
            aria-label="Session password"
            placeholder="Session password"
            value={password}
            disabled={off}
            onChange={(event) => {
              setPassword(event.target.value);
            }}
          />
          {showSaveHint && (
            <p className="text-xs text-muted-foreground">
              Always approve saves this password, encrypted, on this computer,
              so later sudo commands run without asking. You can remove it in
              Settings, Computer.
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
          Approve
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
          Always approve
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
          Deny
        </button>
      </div>
    </form>
  );
}
