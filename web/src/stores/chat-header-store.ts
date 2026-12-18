import { create } from "zustand";
import type { ThreadCost } from "@/lib/api/resources/thread-costs";
import type { ModelCredentialSource } from "@/types/models";

/** The project a conversation lives in (or will be created in). */
export interface ChatHeaderProject {
  id: string;
  name: string;
  emoji: string | null;
  color: string | null;
  imageRevision: string | null;
  folderId: string | null;
  /** Folder path inside the project, e.g. "Specs / Drafts". */
  folderPath: string | null;
  href: string;
}

interface ChatHeaderState {
  /** The thread's agent — the header links to its page when set. */
  agentId: string | null;
  agentName: string | null;
  agentEmoji: string | null;
  agentColor: string | null;
  agentImageRevision: string | null;
  modelId: string | null;
  /** The thread's owner: only they see the quota of their own subscription. */
  ownerId: string | null;
  /** The thread's billing choice; null = the subscription when it serves. */
  credentialSource: ModelCredentialSource | null;
  /** Set for trigger-fired threads: the trigger's id, name and firing time. */
  triggerId: string | null;
  triggerName: string | null;
  triggerRunAt: string | null;
  /** The open thread's cost estimate, shown beside its model. */
  cost: ThreadCost | null;
  setCost: (cost: ThreadCost | null) => void;
  project: ChatHeaderProject | null;
  setProject: (project: ChatHeaderProject | null) => void;
  /** The codebase a conversation works on (or will be created on). */
  codebaseId: string | null;
  setCodebaseId: (codebaseId: string | null) => void;
  /** Set by the thread's side panel: shows the project's context or
   *  instructions beside the conversation. */
  openProjectPanel: ((view: "context" | "instructions") => void) | null;
  setOpenProjectPanel: (
    open: ((view: "context" | "instructions") => void) | null,
  ) => void;
  /** Set by the thread page when the viewer may move the conversation:
   *  takes it out of its project. */
  detachProject: (() => void) | null;
  setDetachProject: (detach: (() => void) | null) => void;
  /** Right-hand slot in the header; chat pages portal actions into it. */
  actionsEl: HTMLElement | null;
  setActionsEl: (element: HTMLElement | null) => void;
  /** Left-hand slot for state controls on an existing conversation. */
  leadingActionsEl: HTMLElement | null;
  setLeadingActionsEl: (element: HTMLElement | null) => void;
  setCurrentChat: (data: {
    agentId?: string | null;
    agentName: string | null;
    agentEmoji: string | null;
    agentColor?: string | null;
    agentImageRevision?: string | null;
    modelId: string | null;
    ownerId?: string | null;
    credentialSource?: ModelCredentialSource | null;
    triggerId?: string | null;
    triggerName?: string | null;
    triggerRunAt?: string | null;
  }) => void;
  clearCurrentChat: () => void;
}

export const useChatHeaderStore = create<ChatHeaderState>((set) => ({
  agentId: null,
  agentName: null,
  agentEmoji: null,
  agentColor: null,
  agentImageRevision: null,
  modelId: null,
  ownerId: null,
  credentialSource: null,
  triggerId: null,
  triggerName: null,
  triggerRunAt: null,
  cost: null,
  setCost: (cost) => {
    set({ cost });
  },
  project: null,
  setProject: (project) => {
    set({ project });
  },
  codebaseId: null,
  setCodebaseId: (codebaseId) => {
    set({ codebaseId });
  },
  openProjectPanel: null,
  setOpenProjectPanel: (openProjectPanel) => {
    set({ openProjectPanel });
  },
  detachProject: null,
  setDetachProject: (detachProject) => {
    set({ detachProject });
  },
  actionsEl: null,
  setActionsEl: (actionsEl) => {
    set({ actionsEl });
  },
  leadingActionsEl: null,
  setLeadingActionsEl: (leadingActionsEl) => {
    set({ leadingActionsEl });
  },
  setCurrentChat: (data) => {
    set({
      agentId: null,
      agentColor: null,
      agentImageRevision: null,
      ownerId: null,
      credentialSource: null,
      triggerId: null,
      triggerName: null,
      triggerRunAt: null,
      ...data,
    });
  },
  clearCurrentChat: () => {
    set({
      agentId: null,
      agentName: null,
      agentEmoji: null,
      agentColor: null,
      agentImageRevision: null,
      modelId: null,
      ownerId: null,
      credentialSource: null,
      triggerId: null,
      triggerName: null,
      triggerRunAt: null,
      cost: null,
      project: null,
      codebaseId: null,
    });
  },
}));
