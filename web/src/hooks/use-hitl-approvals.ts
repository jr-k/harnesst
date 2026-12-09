import { useCallback, useEffect, useRef, useState } from "react";

/** `respond` skips the tool and hands the model the user's own answer
 *  instead; `reject` ends the turn. */
export type HitlDecision = "approve" | "reject" | "respond";

/**
 * The `input.respond` payload. Addressed form (interrupt id + decisions keyed
 * by tool-call id): the backend validates the batch against the checkpoint (a
 * stale approval is a 409, not a resume of whatever pends now) and orders the
 * decisions itself. Positional form (`{type}` only, in action-request order):
 * used when a pending call has no id — the backend keys such calls
 * `approval-<index>`, which the client cannot reproduce.
 */
export type HitlResponse = {
  decisions: { tool_call_id?: string; type: HitlDecision; message?: string }[];
};

type UseHitlApprovalsArgs<TPending extends { id: string }> = {
  /** Id of the pending interrupt; `null` forces the positional form. */
  interruptId: string | null;
  /** The tool calls the interrupt is waiting on; empty when not interrupted. */
  pendingToolCalls: TPending[];
  /** Resume the run — `stream.respond(response, { interruptId })`. */
  respond: (
    response: HitlResponse,
    interruptId: string | null,
  ) => Promise<void>;
  /** Hold a complete batch until this is true (e.g. another resume is in
   *  flight — the thread accepts one run at a time). Default: send at once. */
  enabled?: boolean;
};

type Recorded = {
  batchKey: string | null;
  decisions: Record<string, HitlDecision>;
  messages: Record<string, string>;
};

/**
 * Collects one approve/reject decision per pending tool call and, once the
 * batch is complete, resumes the interrupted run exactly once.
 *
 * Decisions belong to one pause: they are dropped as soon as the interrupt
 * stops pending. A resume that fails leaves the same interrupt in the
 * checkpoint, and it must come back undecided rather than locked on the
 * choice that never took effect.
 */
export function useHitlApprovals<TPending extends { id: string }>({
  interruptId,
  pendingToolCalls,
  respond,
  enabled = true,
}: UseHitlApprovalsArgs<TPending>) {
  const batchKey =
    pendingToolCalls.length === 0
      ? null
      : (interruptId ?? pendingToolCalls.map((tc) => tc.id).join("|"));
  const [recorded, setRecorded] = useState<Recorded>({
    batchKey,
    decisions: {},
    messages: {},
  });
  if (recorded.batchKey !== batchKey) {
    setRecorded({ batchKey, decisions: {}, messages: {} });
  }
  const current = recorded.batchKey === batchKey ? recorded : EMPTY_RECORDED;
  const { decisions, messages } = current;
  const submittedBatch = useRef<string | null>(null);

  useEffect(() => {
    submittedBatch.current = null;
  }, [batchKey]);

  useEffect(() => {
    if (!enabled || batchKey == null) return;
    if (!pendingToolCalls.every((tc) => decisions[tc.id])) return;
    if (submittedBatch.current === batchKey) return;
    submittedBatch.current = batchKey;

    void respond(
      {
        decisions: pendingToolCalls.map((tc) => {
          const message = messages[tc.id];
          return {
            ...(interruptId ? { tool_call_id: tc.id } : {}),
            type: decisions[tc.id],
            ...(message ? { message } : {}),
          };
        }),
      },
      interruptId,
    ).catch(() => {
      if (submittedBatch.current !== batchKey) return;
      submittedBatch.current = null;
      setRecorded((current) =>
        current.batchKey === batchKey
          ? { batchKey, decisions: {}, messages: {} }
          : current,
      );
    });
  }, [
    batchKey,
    enabled,
    interruptId,
    pendingToolCalls,
    decisions,
    messages,
    respond,
  ]);

  const recordDecision = useCallback(
    (toolCallId: string, type: HitlDecision, message?: string) => {
      setRecorded((current) => ({
        ...current,
        decisions: { ...current.decisions, [toolCallId]: type },
        messages: message
          ? { ...current.messages, [toolCallId]: message }
          : current.messages,
      }));
    },
    [],
  );

  return { decisions, recordDecision };
}

const EMPTY_RECORDED: Recorded = {
  batchKey: null,
  decisions: {},
  messages: {},
};
