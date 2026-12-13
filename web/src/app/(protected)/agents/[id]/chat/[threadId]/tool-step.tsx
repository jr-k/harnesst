"use client";

import { memo, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AppWindow,
  BanIcon,
  Globe2,
  Loader2,
  MessageSquareText,
  Monitor,
  Settings2,
  XCircleIcon,
} from "lucide-react";
import { toast } from "sonner";
import { useLocale, useTranslations } from "next-intl";
import { parseToolPayload } from "@langchain/langgraph-sdk/stream";
import {
  ChainStep,
  ChainStepIcon,
  NeedsApprovalBadge,
  NeedsInputBadge,
  StepCode,
  StepSection,
  humanizeToolName,
  isSandboxTool,
  summarizeToolArgs,
} from "@/components/ai-elements/chain-of-thought";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { isDesktop } from "@/lib/desktop";
import { fetchThreadMessage } from "@/lib/api/thread-messages";
import { getApiErrorMessage } from "@/lib/api/errors";
import { useUserStore } from "@/stores/user-store";
import {
  mcpServerImageUrl,
  setAgentMcpToolStatus,
} from "@/lib/api/resources/mcp-servers";
import { sandboxImageUrl } from "@/lib/api/resources/sandboxes";
import { computerServerName } from "@/lib/api/resources/computers";
import { useComputersStore } from "@/stores/computers-store";
import { useBrowserPanel } from "@/components/artifacts/workspace";
import { SANDBOX_PROVIDER_ICONS } from "@/lib/sandbox-providers";
import type { MCPServer } from "@/types/mcp-servers";
import {
  type AgentPermission,
  type AgentResourceSandbox,
  canConfigureAgent,
} from "@/types/agents";
import type { HitlDecision } from "@/hooks/use-hitl-approvals";
import {
  type ToolCallView,
  type ToolStepState,
  getCustomAnswer,
  getToolMetadata,
} from "@/lib/transcript";

type ToolIdentity = {
  serverName: string;
  /** The workspace MCP server behind the tool, when there is one. */
  serverId?: string;
  toolName: string;
  icon: string | undefined;
  iconKind?: "web" | "computer" | "browser";
};

/** Servers every desktop run carries without a workspace row
 * (`backend/app/desktop/builtin_mcp.py`). */
const DESKTOP_BUILTIN_SERVERS: readonly {
  name: string;
  icon?: string;
  iconKind?: "computer" | "browser";
}[] = isDesktop
  ? [
      { name: "Harnesst", icon: "/logo.svg" },
      { name: "Computer", iconKind: "computer" },
      { name: "Browser", iconKind: "browser" },
    ]
  : [];

export type DescribeTool = (toolName: string) => ToolIdentity;

/** Resolve `<server>_<tool>` names against the workspace's MCP servers. */
export function useDescribeTool(
  mcpServers: readonly Pick<
    MCPServer,
    "id" | "name" | "iconUrl" | "imageRevision"
  >[],
  sandbox?: AgentResourceSandbox,
): DescribeTool {
  const t = useTranslations("chat.tools");
  const tModes = useTranslations("chat.toolModes");
  const computers = useComputersStore((state) => state.computers);
  const fetchComputers = useComputersStore((state) => state.fetchComputers);
  useEffect(() => {
    fetchComputers().catch(() => undefined);
  }, [fetchComputers]);

  return useMemo(() => {
    const builtins = [
      ...DESKTOP_BUILTIN_SERVERS,
      ...computers.flatMap((computer) => [
        {
          name: computerServerName(computer),
          icon: undefined,
          iconKind: "computer" as const,
        },
        {
          name: `Browser ${computer.name}`,
          icon: undefined,
          iconKind: "browser" as const,
        },
      ]),
    ];
    const known = [
      ...mcpServers.map((s) => s.name),
      ...builtins.map((s) => s.name),
    ].sort((a, b) => b.length - a.length);
    return (name: string) => {
      if (isSandboxTool(name)) {
        return {
          serverName: sandbox?.name ?? t("codeExecution"),
          toolName: name,
          icon: sandbox
            ? sandbox.imageRevision
              ? sandboxImageUrl(sandbox.id, sandbox.imageRevision)
              : SANDBOX_PROVIDER_ICONS[sandbox.provider]
            : undefined,
        };
      }
      if (/^(?:web_search|google_search)(?:_\d+)?$/.test(name)) {
        return {
          serverName: t("webSearch"),
          toolName: "web_search",
          icon: undefined,
          iconKind: "web",
        };
      }
      const { serverName, toolName } = getToolMetadata(name, known);
      const builtin = builtins.find(
        (candidate) => candidate.name === serverName,
      );
      if (builtin) {
        return {
          serverName,
          toolName,
          icon: builtin.icon,
          iconKind: builtin.iconKind,
        };
      }
      const server = mcpServers.find((candidate) => candidate.name === serverName);
      if (!server && /^search_mcp_tools(?:_\d+)?$/.test(name)) {
        return {
          serverName: tModes("precision"),
          toolName: "find_tools",
          icon: "/pwa-icon-192.png",
        };
      }
      if (!server && /^load_mcp_tools(?:_\d+)?$/.test(name)) {
        return {
          serverName: tModes("precision"),
          toolName: "load_tools",
          icon: "/pwa-icon-192.png",
        };
      }
      return {
        serverName,
        serverId: server?.id,
        toolName,
        icon:
          server?.imageRevision != null
            ? mcpServerImageUrl(server.id, server.imageRevision)
            : server?.iconUrl,
      };
    };
  }, [computers, mcpServers, sandbox, t, tModes]);
}

type ToolStepApproval = {
  decided: HitlDecision | undefined;
  disabled: boolean;
  /** `message` carries the user's custom answer, for `respond`. */
  onDecide: (decision: HitlDecision, message?: string) => void;
};

export type ToolStepProps = {
  tc: ToolCallView;
  state: ToolStepState;
  describe: DescribeTool;
  /** Smaller type, for a subagent's nested rail. */
  nested?: boolean;
  /** Approve / deny footer — root chains only. */
  approval?: ToolStepApproval;
  /** The agent whose tool settings gate this call; an editor of it can
   *  turn an approval into "always allow". */
  agent?: { id: string; currentUserPermission?: AgentPermission | null };
  /** MCP elicitation controls rendered inside the paused tool step. */
  input?: ReactNode;
};

/** One tool call on the chain rail, at the root or nested in a subagent. */
export const ToolStep = memo(function ToolStep({
  tc,
  state,
  describe,
  nested = false,
  approval,
  agent,
  input,
}: ToolStepProps) {
  const t = useTranslations("chat.tools");
  const { serverName, serverId, toolName, icon, iconKind } = describe(tc.name);
  const awaiting = state === "awaiting-approval";
  const awaitingInput = state === "awaiting-input";
  const showResult =
    state === "rejected" || state === "error" || tc.output !== undefined;
  const showApproval = awaiting && approval != null;
  const customAnswer = state === "answered" ? getCustomAnswer(tc) : null;
  const [answering, setAnswering] = useState(false);
  const isComputer = iconKind === "computer";
  const autoApproveComputer = useUserStore(
    (s) => s.user?.autoApproveComputerTools ?? false,
  );
  const setAutoApproveComputer = useUserStore(
    (s) => s.setAutoApproveComputerTools,
  );
  const [allowingAll, setAllowingAll] = useState(false);
  const stepApproval =
    approval && allowingAll ? { ...approval, disabled: true } : approval;
  const canAlwaysAllow =
    serverId != null &&
    agent != null &&
    canConfigureAgent(agent.currentUserPermission);

  // Calls that paused before Computer actions were allowed still need a
  // decision; give it for the user once they are.
  const onDecide = approval?.onDecide;
  const autoApprove =
    showApproval &&
    isComputer &&
    autoApproveComputer &&
    approval.decided == null &&
    !approval.disabled;
  useEffect(() => {
    if (autoApprove) onDecide?.("approve");
  }, [autoApprove, onDecide]);

  const allowAllComputer = () => {
    setAllowingAll(true);
    setAutoApproveComputer(true)
      .catch((err: unknown) => {
        toast.error(
          getApiErrorMessage(err, t("errors.allowAllComputer")),
        );
        approval?.onDecide("approve");
      })
      .finally(() => {
        setAllowingAll(false);
      });
  };

  const alwaysAllowTool = () => {
    if (agent == null || serverId == null) return;
    setAllowingAll(true);
    setAgentMcpToolStatus(agent.id, serverId, toolName, "always_allow")
      .catch((err: unknown) => {
        toast.error(getApiErrorMessage(err, t("errors.alwaysAllow")));
      })
      .finally(() => {
        setAllowingAll(false);
        approval?.onDecide("approve");
      });
  };
  const hasDetails =
    tc.args !== undefined || showResult || showApproval || input != null;

  const meta =
    awaitingInput ? (
      <NeedsInputBadge />
    ) : state === "awaiting-approval" ? (
      <NeedsApprovalBadge />
    ) : state === "running" ? (
      <Loader2 className="size-3 animate-spin text-brand" />
    ) : state === "error" ? (
      <XCircleIcon className="size-3.5 text-destructive" />
    ) : state === "rejected" ? (
      <BanIcon className="size-3.5 text-meta dark:text-panel-dim" />
    ) : state === "answered" ? (
      <MessageSquareText className="size-3.5 text-meta dark:text-panel-dim" />
    ) : undefined;

  return (
    <ChainStep
      nested={nested}
      node={
        <ChainStepIcon
          icon={icon}
          name={serverName}
          fallback={
            iconKind === "web" ? (
              <Globe2 className="size-[13px] text-label dark:text-panel-dim" />
            ) : iconKind === "computer" ? (
              <Monitor className="size-[13px] text-label dark:text-panel-dim" />
            ) : iconKind === "browser" ? (
              <AppWindow className="size-[13px] text-label dark:text-panel-dim" />
            ) : undefined
          }
        />
      }
      title={humanizeToolName(toolName)}
      summary={summarizeToolArgs(tc.args)}
      meta={meta}
      lockOpen={
        awaitingInput || (awaiting && approval?.decided == null)
      }
    >
      {hasDetails && (
        <>
          {tc.args !== undefined && (
            <StepSection label={t("sections.parameters")}>
              <StepCode value={tc.args} />
            </StepSection>
          )}
          {state === "rejected" ? (
            <StepSection label={t("sections.denied")}>
              <StepCode value={t("deniedDetail")} />
            </StepSection>
          ) : customAnswer != null ? (
            <StepSection label={t("sections.yourAnswer")}>
              <StepCode value={customAnswer} />
            </StepSection>
          ) : state === "error" ? (
            <StepSection label={t("sections.error")} error>
              <StepCode value={tc.error} />
            </StepSection>
          ) : (
            tc.output !== undefined && (
              <StepSection label={t("sections.result")}>
                <ToolResult key={tc.resultMessageId ?? tc.id} tc={tc} />
              </StepSection>
            )
          )}
          {showApproval && stepApproval && answering && (
            <CustomAnswerForm
              disabled={stepApproval.decided != null || stepApproval.disabled}
              onCancel={() => {
                setAnswering(false);
              }}
              onSubmit={(message) => {
                stepApproval.onDecide("respond", message);
              }}
            />
          )}
          {showApproval && stepApproval && !answering && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <ApprovalButton
                approval={stepApproval}
                decision="approve"
                className="bg-foreground text-background transition-opacity hover:opacity-90"
              >
                {t("approve")}
              </ApprovalButton>
              <ApprovalButton
                approval={stepApproval}
                decision="reject"
                className="border border-input bg-card text-foreground transition-colors hover:border-border-hover"
              >
                {t("deny")}
              </ApprovalButton>
              <button
                type="button"
                disabled={stepApproval.decided != null || stepApproval.disabled}
                onClick={() => {
                  setAnswering(true);
                }}
                title={t("customAnswerHint")}
                className={cn(
                  "shrink-0 cursor-pointer whitespace-nowrap rounded-[7px] border border-input bg-card px-4 py-1.5 text-[12.5px] font-semibold text-foreground transition-colors hover:border-border-hover disabled:cursor-not-allowed",
                  stepApproval.decided != null &&
                    stepApproval.decided !== "respond" &&
                    "opacity-40",
                )}
              >
                {t("customAnswer")}
              </button>
              {canAlwaysAllow && (
                <button
                  type="button"
                  disabled={
                    stepApproval.decided != null || stepApproval.disabled
                  }
                  onClick={alwaysAllowTool}
                  title={t("alwaysAllowHint", { tool: humanizeToolName(toolName) })}
                  className="shrink-0 cursor-pointer whitespace-nowrap rounded-[7px] border border-input bg-card px-4 py-1.5 text-[12.5px] font-semibold text-foreground transition-colors hover:border-border-hover disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {allowingAll ? t("allowing") : t("alwaysAllow")}
                </button>
              )}
              {isComputer && (
                <>
                  <button
                    type="button"
                    disabled={
                      stepApproval.decided != null || stepApproval.disabled
                    }
                    onClick={allowAllComputer}
                    className="shrink-0 cursor-pointer whitespace-nowrap rounded-[7px] border border-input bg-card px-4 py-1.5 text-[12.5px] font-semibold text-foreground transition-colors hover:border-border-hover disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {allowingAll ? t("allowing") : t("allowAllComputer")}
                  </button>
                  <Link
                    href="/settings?tab=profile&section=computer"
                    className="ml-auto inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11.5px] font-medium text-meta transition-colors hover:text-foreground dark:text-panel-dim dark:hover:text-panel-body"
                  >
                    <Settings2 className="size-3" />
                    {t("approvalSettings")}
                  </Link>
                </>
              )}
            </div>
          )}
          {iconKind === "browser" && <ShowBrowserButton />}
          {input}
        </>
      )}
    </ChainStep>
  );
});

/** Brings the thread's browser back into the panel, in the desktop app. */
const ShowBrowserButton = () => {
  const t = useTranslations("chat.tools");
  const browser = useBrowserPanel();
  if (!browser.available) return null;
  return (
    <button
      type="button"
      onClick={browser.open}
      className="mt-1 inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] border border-input bg-card px-3 py-1.5 text-[12.5px] font-semibold text-foreground transition-colors hover:border-border-hover"
    >
      <AppWindow className="size-3.5" />
      {t("showBrowser")}
    </button>
  );
};

/**
 * A step's result. The thread snapshot carries at most a preview of a large
 * result (`tc.truncatedChars`); the rest is fetched when the step is expanded
 * — `ChainStep` mounts its content only while open, so mounting *is* the
 * expand — and a page load never parses or lays out megabytes of tool output
 * nobody looked at.
 */
const ToolResult = ({ tc }: { tc: ToolCallView }) => {
  // Keyed by the result message in `ToolStep`, so a different result mounts a
  // fresh instance: no load state leaks from one message to the next.
  const t = useTranslations("chat.tools");
  const locale = useLocale();
  const params = useParams<{ threadId?: string }>();
  const threadId = params.threadId;
  const [full, setFull] = useState<{ forMessage: string; output: unknown } | null>(
    null,
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const loaded =
    full != null && full.forMessage === tc.resultMessageId ? full.output : undefined;
  const truncated = loaded === undefined && tc.truncatedChars != null;
  // A result without a persisted message id (or outside a thread route) can
  // only show its preview; the note still says so.
  const canLoad = truncated && tc.resultMessageId != null && threadId != null;
  // Loading is implied: a loadable result with no error yet is being fetched.
  const loading = canLoad && loadError == null;

  useEffect(() => {
    if (!canLoad || loadError != null) return;
    const messageId = tc.resultMessageId as string;
    let cancelled = false;
    fetchThreadMessage(threadId as string, messageId)
      .then((message) => {
        if (cancelled) return;
        const content = message.content;
        setFull({
          forMessage: messageId,
          output: typeof content === "string" ? parseToolPayload(content) : content,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(
          err instanceof Error ? err.message : t("errors.loadOutput"),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [canLoad, threadId, tc.resultMessageId, loadError, attempt, t]);
  const chars = (n: number) => formatChars(n, t, locale);

  return (
    <>
      <StepCode value={loaded ?? tc.output} />
      {truncated && (
        <div className="flex items-center gap-2 pt-1 text-[11.5px] text-meta dark:text-panel-dim">
          {loading ? (
            <>
              <Loader2 className="size-3 animate-spin" />
              <span>
                {t("output.loading", { size: chars(tc.truncatedChars ?? 0) })}
              </span>
            </>
          ) : (
            <>
              <span>
                {t("output.preview", {
                  shown: chars(String(tc.output ?? "").length),
                  total: chars(tc.truncatedChars ?? 0),
                })}
              </span>
              {loadError && <span className="text-destructive">{loadError}</span>}
              {canLoad && (
                <button
                  type="button"
                  onClick={() => {
                    setLoadError(null);
                    setAttempt((n) => n + 1);
                  }}
                  className="cursor-pointer font-semibold text-brand underline-offset-2 hover:underline dark:text-panel-terminal"
                >
                  {t("output.retry")}
                </button>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
};

const formatChars = (
  n: number,
  t: ReturnType<typeof useTranslations<"chat.tools">>,
  locale: string,
): string =>
  n >= 1_000_000
    ? t("output.millionChars", {
        value: new Intl.NumberFormat(locale, {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        }).format(n / 1_000_000),
      })
    : n >= 1_000
      ? t("output.thousandChars", {
          value: new Intl.NumberFormat(locale).format(Math.round(n / 1_000)),
        })
      : t("output.chars", { count: n });

/** The user's reply in place of the tool: it does not run, and the agent
 *  goes on with this answer instead. */
const CustomAnswerForm = ({
  disabled,
  onCancel,
  onSubmit,
}: {
  disabled: boolean;
  onCancel: () => void;
  onSubmit: (message: string) => void;
}) => {
  const t = useTranslations("chat.tools");
  const tc = useTranslations("common");
  const [message, setMessage] = useState("");
  const trimmed = message.trim();
  const submit = () => {
    if (trimmed && !disabled) onSubmit(trimmed);
  };
  return (
    <form
      className="space-y-2 pt-1"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Textarea
        autoFocus
        value={message}
        disabled={disabled}
        onChange={(event) => {
          setMessage(event.target.value);
        }}
        onKeyDown={(event) => {
          if (
            event.key === "Enter" &&
            !event.shiftKey &&
            !event.nativeEvent.isComposing
          ) {
            event.preventDefault();
            submit();
          }
        }}
        placeholder={t("customAnswerPlaceholder")}
        className="min-h-16 rounded-[7px] text-[13px] md:text-[13px]"
      />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          disabled={disabled || !trimmed}
          className="shrink-0 cursor-pointer whitespace-nowrap rounded-[7px] bg-foreground px-4 py-1.5 text-[12.5px] font-semibold text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {t("sendAnswer")}
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={onCancel}
          className="shrink-0 cursor-pointer whitespace-nowrap rounded-[7px] border border-input bg-card px-4 py-1.5 text-[12.5px] font-semibold text-foreground transition-colors hover:border-border-hover disabled:cursor-not-allowed disabled:opacity-40"
        >
          {tc("cancel")}
        </button>
      </div>
    </form>
  );
};

const ApprovalButton = ({
  approval,
  decision,
  className,
  children,
}: {
  approval: ToolStepApproval;
  decision: HitlDecision;
  className: string;
  children: string;
}) => (
  <button
    type="button"
    disabled={approval.decided != null || approval.disabled}
    onClick={() => {
      approval.onDecide(decision);
    }}
    className={cn(
      "shrink-0 cursor-pointer whitespace-nowrap rounded-[7px] px-4 py-1.5 text-[12.5px] font-semibold disabled:cursor-not-allowed",
      className,
      approval.decided != null && approval.decided !== decision && "opacity-40",
    )}
  >
    {children}
  </button>
);
