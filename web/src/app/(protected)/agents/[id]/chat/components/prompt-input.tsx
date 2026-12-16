"use client";

import { cn } from "@/lib/utils";
import { ModelSelectorLogo } from "@/components/ai-elements/model-selector";
import { handleKeyboardListNavigation } from "@/lib/keyboard-list-navigation";
import { effortLabel } from "@/lib/reasoning-effort";
import {
	hasTouchKeyboard,
	PromptInput,
	PromptInputAddAttachmentButton,
	PromptInputAttachment,
	PromptInputAttachments,
	PromptInputBody,
	PromptInputButton,
	PromptInputFooter,
	type PromptInputMessage,
	PromptInputTextarea,
	PromptInputTools,
	usePromptInputController,
	usePromptInputDraft,
} from "@/components/ai-elements/prompt-input";
import type { BaseMessage } from "@langchain/core/messages";
import {
	isAIMessage,
	isHumanMessage,
	isToolMessage,
} from "@langchain/core/messages";
import {
	BoxIcon,
	BrainIcon,
	ChartNoAxesColumnIncreasingIcon,
	CheckIcon,
	ChevronRightIcon,
	CodeXmlIcon,
	CpuIcon,
	KeyRoundIcon,
	Loader2,
	PaperclipIcon,
	PencilIcon,
	PlugIcon,
	PlusIcon,
	ScrollTextIcon,
	TriangleAlertIcon,
	UserRoundIcon,
	WalletIcon,
	XIcon,
} from "lucide-react";
import {
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useLocale, useTranslations } from "next-intl";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { useMcpOAuth } from "@/components/providers/mcp-oauth-provider";
import { useModelAccess } from "@/hooks/use-model-access";
import { useModelsStore } from "@/stores/models-store";
import { useUserStore } from "@/stores/user-store";
import { useChatHeaderStore } from "@/stores/chat-header-store";
import { Model, type ModelCredentialSource } from "@/types/models";
import { MCPServer } from "@/types/mcp-servers";
import { ConnectServersDialog } from "./connect-servers-dialog";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
import { SearchBar } from "@/components/ui/search-bar";
import { Switch } from "@/components/ui/switch";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import { getApiErrorMessage, toApiError } from "@/lib/api/errors";
import * as agentsApi from "@/lib/api/resources/agents";
import { codeModeVisible } from "@/lib/code-mode";
import type { ToolDiscoveryMode } from "@/types/agents";
import type { QueuedPrompt } from "@/types/runs";
import type {
	ThreadResourceSettings,
	ThreadToolMode,
} from "@/types/threads";
import { PromptQueue } from "./prompt-queue";
import {
	type SkillCommand,
	SkillCommandMenu,
	filterCommands,
	findSlashQuery,
	invokedSkillsInText,
	removeInvocation,
	useSkillCatalog,
} from "./skill-command-menu";
import {
	ContextRing,
	ContextUsagePanel,
	contextGaugeLabel,
	contextUsage,
} from "./context-gauge";

// Harnesst composer pills: 34px tall, 999px radius, on the hover tint.
const composerPillClass = cn(
	"h-[34px] max-w-full shrink-0 whitespace-nowrap px-3 gap-2 rounded-full",
	"text-[13px] font-medium text-foreground",
	"bg-hover dark:bg-white/5",
	"hover:bg-hover dark:hover:bg-white/10",
	"data-[state=open]:bg-hover dark:data-[state=open]:bg-white/10",
	"disabled:opacity-60 disabled:cursor-not-allowed",
	"transition-colors",
);

// Inside the mobile options sheet the composer pills become full-width rows.
// The first child is the row's icon: a fixed 20px slot keeps labels aligned
// whether it is an 18px glyph or a 16px provider logo.
const mobileOptionRowClass = cn(
	"max-md:h-12 max-md:w-full max-md:max-w-none max-md:justify-start max-md:gap-3 max-md:rounded-xl max-md:!px-3",
	"max-md:bg-transparent max-md:text-[15px] max-md:dark:bg-transparent",
	"max-md:hover:bg-hover max-md:dark:hover:bg-white/5",
	"max-md:[&>:first-child]:size-5 max-md:[&>:first-child]:shrink-0",
	"max-md:[&>svg:first-child]:p-px max-md:[&>img:first-child]:p-0.5",
	"max-md:[&>svg]:text-subtle max-md:dark:[&>svg]:text-panel-body",
);
const mobileOptionChevronClass =
	"hidden max-md:block max-md:size-4 max-md:shrink-0 max-md:text-meta";
const mobileOptionValueClass =
	"truncate text-left max-md:ml-auto max-md:pl-3 max-md:font-normal max-md:text-meta max-md:dark:text-panel-dim";

const MobileOptionLabel = ({ children }: { children: string }) => (
	<span className="hidden text-left text-foreground max-md:inline">
		{children}
	</span>
);

const CREDENTIAL_SOURCE_OPTIONS = [
	{ value: "api_key", labelKey: "apiKey", icon: KeyRoundIcon },
	{ value: "account", labelKey: "account", icon: UserRoundIcon },
] as const satisfies readonly {
	value: ModelCredentialSource;
	labelKey: string;
	icon: typeof KeyRoundIcon;
}[];

// Two-way switch picking which credential pays for the conversation's
// tokens. Inside the mobile options sheet it becomes a labelled row. A
// credential the user does not have stays clickable, greyed out: picking it
// leads to where it is configured.
const CredentialSourceSwitch = ({
	value,
	available,
	providerName,
	subscriptionName,
	canConfigureApiKey,
	disabled,
	pending,
	onChange,
	onConfigure,
}: {
	value: ModelCredentialSource;
	available: ModelCredentialSource[];
	providerName: string;
	subscriptionName: string;
	canConfigureApiKey: boolean;
	disabled: boolean;
	pending: boolean;
	onChange: (source: ModelCredentialSource) => void;
	onConfigure: (source: ModelCredentialSource) => void;
}) => {
	const t = useTranslations("chat.composer.billing");
	const selectedIndex = CREDENTIAL_SOURCE_OPTIONS.findIndex(
		(option) => option.value === value,
	);
	return (
		<div
			className={cn(
				"flex shrink-0 items-center",
				"max-md:order-3 max-md:h-12 max-md:w-full max-md:gap-3 max-md:px-3",
			)}
		>
			<span className="hidden size-5 shrink-0 items-center justify-center text-subtle max-md:flex dark:text-panel-body">
				<WalletIcon className="size-[18px]" />
			</span>
			<MobileOptionLabel>{t("label")}</MobileOptionLabel>
			<div
				role="radiogroup"
				aria-label={t("groupLabel")}
				className={cn(
					"relative grid h-[34px] grid-cols-2 rounded-full p-0.5",
					"bg-hover dark:bg-white/5",
					"max-md:ml-auto",
					disabled && "opacity-60",
				)}
			>
				<span
					aria-hidden
					className="pointer-events-none absolute inset-y-0.5 left-0.5 w-[calc((100%-4px)/2)] rounded-full bg-card shadow-[0_1px_3px_rgba(0,0,0,0.1)] transition-transform duration-200 ease-out dark:bg-white/[0.12] dark:shadow-none"
					style={{ transform: `translateX(${selectedIndex * 100}%)` }}
				/>
				{CREDENTIAL_SOURCE_OPTIONS.map((option) => {
					const Icon = option.icon;
					const checked = option.value === value;
					const unavailable = !available.includes(option.value);
					const label = t(option.labelKey);
					const hint = unavailable
						? option.value === "api_key"
							? canConfigureApiKey
								? t("noApiKeyAdmin", { provider: providerName })
								: t("noApiKey", { provider: providerName })
							: t("noSubscription", { subscription: subscriptionName })
						: option.value === "api_key"
							? t("billedToApiKey")
							: t("billedToSubscription", { subscription: subscriptionName });
					return (
						<Tooltip key={option.value}>
							<TooltipTrigger asChild>
								<button
									type="button"
									role="radio"
									aria-checked={checked}
									aria-label={`${label}. ${hint}`}
									disabled={disabled}
									onClick={() => {
										if (unavailable) onConfigure(option.value);
										else onChange(option.value);
									}}
									className={cn(
										"relative z-[1] flex w-[34px] items-center justify-center rounded-full",
										"outline-none transition-colors",
										"focus-visible:ring-2 focus-visible:ring-ring",
										"disabled:cursor-not-allowed enabled:cursor-pointer",
										unavailable
											? "text-meta opacity-40 enabled:hover:opacity-70 dark:text-panel-dim"
											: checked
												? "text-foreground"
												: "text-meta enabled:hover:text-foreground dark:text-panel-dim",
									)}
								>
									{pending && checked ? (
										<Loader2 className="size-3.5 animate-spin" />
									) : (
										<Icon className="size-3.5" />
									)}
								</button>
							</TooltipTrigger>
							<TooltipContent
								side="top"
								sideOffset={8}
								className="max-w-[220px] rounded-[10px] px-3 py-2 text-left"
							>
								<p className="text-[12.5px] font-semibold">
									{label}
									{unavailable ? (
										<span className="font-normal opacity-60"> {t("notSetUp")}</span>
									) : (
										checked && (
											<span className="font-normal opacity-60"> {t("active")}</span>
										)
									)}
								</p>
								<p className="mt-0.5 text-[11.5px] font-normal leading-4 opacity-75">
									{hint}
								</p>
							</TooltipContent>
						</Tooltip>
					);
				})}
			</div>
		</div>
	);
};

// Turns the agent's code mode on or off for this conversation. Inside the
// mobile options sheet it becomes a labelled row.
const CodeModeSwitch = ({
	enabled,
	disabled,
	pending,
	hint,
	onChange,
}: {
	enabled: boolean;
	disabled: boolean;
	pending: boolean;
	hint: string;
	onChange: (enabled: boolean) => void;
}) => {
	const t = useTranslations("chat.composer.codeMode");
	return (
	<label
		title={hint}
		className={cn(
			composerPillClass,
			mobileOptionRowClass,
			"inline-flex items-center",
			"max-md:order-5",
			disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer",
		)}
	>
		{pending ? (
			<Loader2 className="size-3.5 animate-spin" />
		) : (
			<CodeXmlIcon className="size-3.5" />
		)}
		<span className="max-md:hidden">{t("short")}</span>
		<MobileOptionLabel>{t("label")}</MobileOptionLabel>
		<Switch
			checked={enabled}
			disabled={disabled}
			aria-label={enabled ? t("turnOff") : t("turnOn")}
			onCheckedChange={onChange}
			className="max-md:ml-auto"
		/>
	</label>
	);
};

// Models whose provider a personal subscription can serve, and where each
// credential is configured.
const SUBSCRIPTION_TARGETS = {
	openai: {
		provider: "openai",
		providerName: "OpenAI",
		subscription: "chatgpt",
		subscriptionName: "ChatGPT",
	},
	anthropic: {
		provider: "anthropic",
		providerName: "Anthropic",
		subscription: "claude",
		subscriptionName: "Claude",
	},
} as const;

const composerMenuClass =
	"max-h-[min(420px,calc(100dvh-2rem))] w-[360px] max-w-[calc(100vw-2rem)] overflow-y-auto";

const STATS_LOADER_MIN_MS = 400;
const MODEL_SETTINGS_HREF = "/settings?tab=models";
const THREAD_TOOL_MODE_LABEL_KEYS = {
	no_tools: "noTools",
	eager: "eager",
	lazy: "lazy",
	precision: "precision",
	force_all: "forceAll",
} as const satisfies Record<ThreadToolMode, string>;
const AGENT_DISCOVERY_TO_THREAD_MODE: Record<
	ToolDiscoveryMode,
	Exclude<ThreadToolMode, "no_tools" | "force_all">
> = {
	disabled: "eager",
	lazy: "lazy",
	local: "precision",
};

interface ChatPromptInputProps {
	agentId: string;
	draftKey: string;
	/** Keep the draft text across page reloads. */
	persistDraft?: boolean;
	onSubmit: (message: PromptInputMessage) => void | Promise<void>;
	status: "submitted" | "streaming" | "ready" | "error";
	queueMode?: boolean;
	className?: string;
	stop?: () => void;
	stopping?: boolean;
	onModelChange?: (modelId: string) => void | Promise<void>;
	selectedModel?: string;
	readOnlyModel?: boolean;
	modelChangeDisabled?: boolean;
	readOnlyEffort?: boolean;
	// Reasoning-effort choice for the selected model; null = the model's default.
	selectedEffort?: string | null;
	// May persist (thread page): the pill shows a pending state and a failure
	// toasts instead of leaving the UI out of sync with the server.
	onEffortChange?: (effort: string | null) => void | Promise<void>;
	// Which credential pays when the selected model is served by both the
	// workspace key and the user's subscription; null = the subscription.
	selectedCredentialSource?: ModelCredentialSource | null;
	onCredentialSourceChange?: (
		source: ModelCredentialSource,
	) => void | Promise<void>;
	// Shown only for an agent with code mode; may persist like the effort.
	codeModeEnabled?: boolean;
	onCodeModeChange?: (enabled: boolean) => void | Promise<void>;
	acceptsFiles?: boolean | null;
	disconnectedServers?: MCPServer[];
	resourceWarning?: string | null;
	onAllConnected?: () => void | Promise<void>;
	resourceSettings: ThreadResourceSettings;
	onResourceSettingsChange: (settings: ThreadResourceSettings) => void;
	resourceSettingsSaving?: boolean;
	queuedPrompts?: QueuedPrompt[];
	onEnqueue?: (message: PromptInputMessage) => Promise<void>;
	onUpdateQueued?: (id: string, text: string) => Promise<void>;
	onBeginQueuedEdit?: (id: string) => Promise<void>;
	onEndQueuedEdit?: (id: string) => Promise<void>;
	onSendQueuedNow?: (id: string) => Promise<void>;
	sendQueuedNowDisabled?: boolean;
	onRemoveQueued?: (id: string) => Promise<void>;
	onReorderQueued?: (orderedIds: string[]) => Promise<void>;
	queueLoading?: boolean;
	onQueueAuthorizationRequired?: () => void;
	submissionDisabled?: boolean;
	completed?: boolean;
	reopening?: boolean;
	onReopen?: () => void;
	conversationMessages?: BaseMessage[];
	loadLatestConversationMessages?: () => Promise<BaseMessage[]>;
	// A sent user message being edited: saving restarts the conversation there.
	messageEdit?: { id: string; text: string } | null;
	onSubmitMessageEdit?: (
		messageId: string,
		message: PromptInputMessage,
	) => Promise<void>;
	onEndMessageEdit?: () => void;
}

const safeHttpUrl = (value: unknown): string | null => {
	if (typeof value !== "string") return null;
	try {
		const url = new URL(value);
		return url.protocol === "http:" || url.protocol === "https:"
			? url.toString()
			: null;
	} catch {
		return null;
	}
};

const ChatPromptInput = ({
	agentId,
	draftKey,
	persistDraft = false,
	onSubmit,
	status,
	queueMode = false,
	className,
	stop,
	stopping = false,
	onModelChange,
	selectedModel: externalSelectedModel,
	readOnlyModel = false,
	modelChangeDisabled = false,
	readOnlyEffort = readOnlyModel,
	selectedEffort = null,
	onEffortChange,
	selectedCredentialSource = null,
	onCredentialSourceChange,
	codeModeEnabled = true,
	onCodeModeChange,
	acceptsFiles = null,
	disconnectedServers = [],
	resourceWarning = null,
	onAllConnected,
	resourceSettings,
	onResourceSettingsChange,
	resourceSettingsSaving = false,
	queuedPrompts = [],
	onEnqueue,
	onUpdateQueued,
	onBeginQueuedEdit,
	onEndQueuedEdit,
	onSendQueuedNow,
	sendQueuedNowDisabled = false,
	onRemoveQueued,
	onReorderQueued,
	queueLoading = false,
	onQueueAuthorizationRequired,
	submissionDisabled = false,
	completed = false,
	reopening = false,
	onReopen,
	conversationMessages,
	loadLatestConversationMessages,
	messageEdit = null,
	onSubmitMessageEdit,
	onEndMessageEdit,
}: ChatPromptInputProps) => {
	const t = useTranslations("chat.composer");
	const tModes = useTranslations("chat.toolModes");
	const locale = useLocale();
	const userId = useUserStore((state) => state.user?.id ?? null);
	usePromptInputDraft(
		draftKey,
		persistDraft && userId ? `harnesst:prompt-draft:${userId}:${draftKey}` : null,
	);
	const { startAuthorization } = useMcpOAuth();
	const [connectDialogOpen, setConnectDialogOpen] = useState(false);
	const [mobileOptionsOpen, setMobileOptionsOpen] = useState(false);
	const models = useModelsStore((state) => state.models);
	const fetchModels = useModelsStore((state) => state.fetchModels);
	const modelsInitialized = useModelsStore((state) => state.isInitialized);
	const isAdmin = useUserStore((state) => state.user?.role === "admin");
	const { apiKeysEnabled, subscriptionsEnabled } = useModelAccess();
	const router = useRouter();
	const noModelAvailable = modelsInitialized && models.length === 0;
	const agentName = useChatHeaderStore((state) => state.agentName);
	const [model, setModel] = useState<string | undefined>(undefined);
	const [modelSelectorOpen, setModelSelectorOpen] = useState(false);
	const [modelSearch, setModelSearch] = useState("");
	const [modelUpdatePending, setModelUpdatePending] = useState(false);
	const [effortUpdatePending, setEffortUpdatePending] = useState(false);
	const [credentialUpdatePending, setCredentialUpdatePending] = useState(false);
	const textareaRef = useRef<HTMLTextAreaElement>(null);
	const initialFocusPendingRef = useRef(true);
	const wasCompletedRef = useRef(completed);
	const controller = usePromptInputController();
	const setThreadDraft = controller.textInput.setDraft;
	const mountedRef = useRef(true);
	const activeDraftKeyRef = useRef(draftKey);
	activeDraftKeyRef.current = draftKey;
	const [editingId, setEditingId] = useState<string | null>(null);
	const [busyId, setBusyId] = useState<string | null>(null);
	const [statsDialogOpen, setStatsDialogOpen] = useState(false);
	const [statsLoading, setStatsLoading] = useState(false);
	const [statsMessages, setStatsMessages] = useState<BaseMessage[] | null>(null);
	const statsRequestRef = useRef(0);
	const [toolDiscoveryConfig, setToolDiscoveryConfig] = useState<{
		agentId: string;
		mode: ToolDiscoveryMode;
		codeMode: boolean;
		sandboxIds: string[];
	} | null>(null);
	const [codeModeUpdatePending, setCodeModeUpdatePending] = useState(false);
	// A direct `onSubmit` (the protocol stream's `submit`) must only happen
	// while the server has no run on the thread: it shows the message
	// optimistically, and if a run is active the server parks it in the
	// queue instead — the prompt then appears in the conversation *and* in
	// the queue. The `queueMode` prop lags a render or two behind the first
	// send, so this lock is held for the whole run (the stream resolves only
	// once the run ends). The stream must still carry the first prompt of
	// an idle thread: that is what attaches it to the thread's events.
	const directRunLockRef = useRef(false);
	const [preparingSubmission, setPreparingSubmission] = useState(false);
	const configurationLocked = modelChangeDisabled || preparingSubmission;
	const draftRef = useRef<string | null>(null);
	// The draft the composer held before a message edit replaced it.
	const messageEditDraftRef = useRef<string | null>(null);
	const appliedMessageEditRef = useRef<string | null>(null);
	const messageEditId = messageEdit?.id ?? null;
	const messageEditText = messageEdit?.text ?? "";
	const effectiveEditingId =
		editingId && queuedPrompts.some((item) => item.id === editingId)
			? editingId
			: null;
	const skillCatalog = useSkillCatalog(agentId);
	const loadSkillCatalog = skillCatalog.load;
	const promptText = controller.textInput.value;
	// The caret while the textarea has the focus; the `/` menu follows it.
	const [caret, setCaret] = useState<number | null>(null);
	const [dismissedSlashStart, setDismissedSlashStart] = useState<number | null>(
		null,
	);
	const [slashActiveIndex, setSlashActiveIndex] = useState(0);
	const slash =
		caret === null || completed ? null : findSlashQuery(promptText, caret);
	const slashOpen = slash !== null && slash.start !== dismissedSlashStart;
	const slashCommands = useMemo(
		() =>
			slashOpen
				? filterCommands(skillCatalog.catalog?.commands ?? [], slash?.query ?? "")
				: [],
		[slashOpen, skillCatalog.catalog, slash?.query],
	);
	const activeSlashIndex = Math.min(
		slashActiveIndex,
		Math.max(0, slashCommands.length - 1),
	);
	const invokedSkills = useMemo(
		() => invokedSkillsInText(promptText, skillCatalog.catalog),
		[promptText, skillCatalog.catalog],
	);
	const mentionsSkill = /(?:^|\s)\/[a-z0-9]/.test(promptText);

	useEffect(() => {
		if (slashOpen) void loadSkillCatalog({ refresh: true }).catch(() => {});
	}, [slashOpen, loadSkillCatalog]);

	useEffect(() => {
		// A restored draft can name skills before the menu was ever opened.
		if (mentionsSkill) void loadSkillCatalog().catch(() => {});
	}, [mentionsSkill, loadSkillCatalog]);

	const pickSkill = (command: SkillCommand) => {
		if (!slash) return;
		const textarea = textareaRef.current;
		const end = slash.start + 1 + slash.query.length;
		const before = promptText.slice(0, slash.start);
		const inserted = `/${command.name} `;
		const next = before + inserted + promptText.slice(end).replace(/^ /, "");
		const position = before.length + inserted.length;
		controller.textInput.setInput(next);
		setSlashActiveIndex(0);
		setCaret(position);
		requestAnimationFrame(() => {
			textarea?.focus();
			textarea?.setSelectionRange(position, position);
		});
	};

	const withInvokedSkills = async (
		message: PromptInputMessage,
	): Promise<PromptInputMessage> => {
		const text = message.text ?? "";
		if (!/(?:^|\s)\/[a-z0-9]/.test(text)) return message;
		const catalog =
			skillCatalog.catalog ?? (await loadSkillCatalog().catch(() => null));
		const skills = invokedSkillsInText(text, catalog);
		return skills.length > 0 ? { ...message, skills } : message;
	};
	const agentToolDiscoveryMode =
		toolDiscoveryConfig?.agentId === agentId
			? toolDiscoveryConfig.mode
			: null;
	const agentDefaultThreadToolMode = agentToolDiscoveryMode
		? AGENT_DISCOVERY_TO_THREAD_MODE[agentToolDiscoveryMode]
		: null;
	const effectiveThreadToolMode =
		resourceSettings.toolMode ?? agentDefaultThreadToolMode;
	// A resume rebuilds the graph from the thread. Changing its tool surface
	// while a run/HITL is active could remove the very tool being resumed.
	const canChangeToolMode = !readOnlyModel && !configurationLocked;
	const agentSandboxIds =
		toolDiscoveryConfig?.agentId === agentId
			? toolDiscoveryConfig.sandboxIds
			: [];
	const showCodeModeSwitch =
		codeModeVisible &&
		onCodeModeChange !== undefined &&
		toolDiscoveryConfig?.agentId === agentId &&
		toolDiscoveryConfig.codeMode &&
		agentSandboxIds.length > 0;
	// Code mode runs in the agent's sandbox, which the conversation may have
	// turned off.
	const codeModeSandboxOn =
		effectiveThreadToolMode === "lazy" ||
		effectiveThreadToolMode === "force_all" ||
		(effectiveThreadToolMode !== "no_tools" &&
			agentSandboxIds.some(
				(id) => !resourceSettings.disabledSandboxIds.includes(id),
			));

	const currentModel = externalSelectedModel ?? model;
	const selectedModelData = models.find((m) => m.id === currentModel);
	const effortLevels = selectedModelData?.reasoningEffortLevels ?? [];
	const effortDefault = selectedModelData?.reasoningEffortDefault ?? null;
	// A stored effort the catalog no longer declares is clamped to the model
	// default at run time — don't display it as if it were in effect. When the
	// model itself is unknown (e.g. disabled, absent from the picker list) the
	// levels can't be checked, so trust the stored value.
	const validatedEffort =
		selectedEffort &&
		(selectedModelData === undefined || effortLevels.includes(selectedEffort))
			? selectedEffort
			: null;
	// Pill label: the explicit choice, else the model's declared default
	// level, else Auto (provider-managed/dynamic).
	const effortPillLabel = validatedEffort
		? effortLabel(validatedEffort)
		: effortDefault
			? effortLabel(effortDefault)
			: t("effortAuto");
	const credentialSources = selectedModelData?.credentialSources ?? [];
	const subscriptionTarget = selectedModelData?.providers.includes("openai")
		? SUBSCRIPTION_TARGETS.openai
		: selectedModelData?.providers.includes("anthropic")
			? SUBSCRIPTION_TARGETS.anthropic
			: null;
	const showCredentialSwitch =
		!readOnlyModel &&
		onCredentialSourceChange !== undefined &&
		apiKeysEnabled &&
		subscriptionsEnabled &&
		subscriptionTarget !== null;
	const effectiveCredentialSource: ModelCredentialSource =
		credentialSources.length === 1
			? credentialSources[0]
			: (selectedCredentialSource ?? "account");
	const vision =
		selectedModelData === undefined || selectedModelData.multimodal;
	useEffect(() => {
		if (vision || acceptsFiles !== false) return;
		const unsupported = controller.attachments.files.filter(
			(file) =>
				file.mediaType.startsWith("image/") &&
				file.mediaType !== "image/svg+xml",
		);
		for (const file of unsupported) {
			controller.attachments.remove(file.id);
		}
		if (unsupported.length > 0) {
			toast.error(t("imagesUnavailable"));
		}
	}, [acceptsFiles, controller.attachments, t, vision]);
	const enabledDisconnectedServers = useMemo(() => {
		if (effectiveThreadToolMode === "no_tools") return [];
		if (
			effectiveThreadToolMode === "lazy" ||
			effectiveThreadToolMode === "force_all"
		) {
			return disconnectedServers;
		}
		const disabledIds = new Set(resourceSettings.disabledMcpServerIds);
		return disconnectedServers.filter((server) => !disabledIds.has(server.id));
	}, [
		disconnectedServers,
		effectiveThreadToolMode,
		resourceSettings.disabledMcpServerIds,
	]);
	const conversationStats = useMemo(() => {
		const messages = statsMessages ?? conversationMessages;
		if (!messages) return null;
		let userMessages = 0;
		let assistantMessages = 0;
		let modelCalls = 0;
		let toolCalls = 0;
		let inputTokens = 0;
		let outputTokens = 0;
		let totalTokens = 0;
		let cachedInputTokens = 0;
		let reasoningTokens = 0;
		let hasUsage = false;
		let hasToolResultSinceLastModelCall = false;
		const calls: {
			number: number;
			phase: "initial" | "follow-up" | "after-tools";
			inputTokens: number;
			outputTokens: number;
			totalTokens: number;
		}[] = [];

		for (const message of messages) {
			if (isHumanMessage(message) && message.name !== "host") {
				userMessages += 1;
				continue;
			}
			if (isToolMessage(message)) {
				hasToolResultSinceLastModelCall = true;
				continue;
			}
			if (!isAIMessage(message)) continue;
			modelCalls += 1;
			toolCalls += message.tool_calls?.length ?? 0;
			if (message.text.trim()) assistantMessages += 1;

			const usage = message.usage_metadata;
			if (!usage) {
				hasToolResultSinceLastModelCall = false;
				continue;
			}
			hasUsage = true;
			const input = usage.input_tokens ?? 0;
			const output = usage.output_tokens ?? 0;
			const total = usage.total_tokens ?? input + output;
			inputTokens += input;
			outputTokens += output;
			totalTokens += total;
			cachedInputTokens += usage.input_token_details?.cache_read ?? 0;
			reasoningTokens += usage.output_token_details?.reasoning ?? 0;
			calls.push({
				number: modelCalls,
				phase:
					calls.length === 0
						? "initial"
						: hasToolResultSinceLastModelCall
							? "after-tools"
							: "follow-up",
				inputTokens: input,
				outputTokens: output,
				totalTokens: total,
			});
			hasToolResultSinceLastModelCall = false;
		}

		const initialInputTokens = calls[0]?.inputTokens ?? 0;
		return {
			userMessages,
			assistantMessages,
			messageCount: userMessages + assistantMessages,
			modelCalls,
			toolCalls,
			inputTokens,
			outputTokens,
			totalTokens,
			cachedInputTokens,
			reasoningTokens,
			hasUsage,
			initialInputTokens,
			laterInputTokens: Math.max(0, inputTokens - initialInputTokens),
			afterToolInputTokens: calls
				.filter((call) => call.phase === "after-tools")
				.reduce((sum, call) => sum + call.inputTokens, 0),
			calls,
		};
	}, [conversationMessages, statsMessages]);

	// Streamed messages carry no response metadata, so the footprint of a run
	// is read back from the durable state once the run ends.
	const [settledMessages, setSettledMessages] = useState<{
		key: string;
		messages: BaseMessage[];
	} | null>(null);
	const previousStatusRef = useRef(status);
	useEffect(() => {
		const previous = previousStatusRef.current;
		previousStatusRef.current = status;
		if (
			!loadLatestConversationMessages ||
			(status !== "ready" && status !== "error") ||
			(previous !== "streaming" && previous !== "submitted")
		) {
			return;
		}
		let cancelled = false;
		const key = draftKey;
		void loadLatestConversationMessages()
			.then((messages) => {
				if (!cancelled) setSettledMessages({ key, messages });
			})
			.catch(() => undefined);
		return () => {
			cancelled = true;
		};
	}, [draftKey, loadLatestConversationMessages, status]);
	const contextWindowUsage = useMemo(() => {
		const contextWindow = selectedModelData?.contextWindow;
		return (
			(settledMessages?.key === draftKey
				? contextUsage(settledMessages.messages, contextWindow)
				: null) ?? contextUsage(conversationMessages, contextWindow)
		);
	}, [
		conversationMessages,
		draftKey,
		selectedModelData?.contextWindow,
		settledMessages,
	]);

	const handleStatsDialogOpenChange = (open: boolean) => {
		setStatsDialogOpen(open);
		const request = ++statsRequestRef.current;
		if (!open || !loadLatestConversationMessages) return;

		setStatsLoading(true);
		void Promise.all([
			loadLatestConversationMessages(),
			new Promise<void>((resolve) => {
				window.setTimeout(resolve, STATS_LOADER_MIN_MS);
			}),
		])
			.then(([messages]) => {
				if (statsRequestRef.current === request) {
					setStatsMessages(messages);
				}
			})
			.catch((error: unknown) => {
				if (statsRequestRef.current === request) {
					toast.error(
						getApiErrorMessage(error, t("errors.statsLoad")),
					);
				}
			})
			.finally(() => {
				if (statsRequestRef.current === request) {
					setStatsLoading(false);
				}
			});
	};

	// Editable composer only: normalize a stale selection in the parent state
	// too (not just the display), so what's shown as Default/Auto is also what
	// gets submitted. Read-only threads keep their pinned value — the backend
	// clamps it at run time. On a thread this persists the clamp; a failure
	// is silent since the server clamps the same way on its own.
	useEffect(() => {
		if (
			!readOnlyEffort &&
			selectedEffort &&
			selectedModelData !== undefined &&
			!selectedModelData.reasoningEffortLevels.includes(selectedEffort)
		) {
			void Promise.resolve(onEffortChange?.(null)).catch(() => undefined);
		}
	}, [readOnlyEffort, selectedEffort, selectedModelData, onEffortChange]);

	useEffect(() => {
		let cancelled = false;
		void agentsApi
			.getAgent(agentId)
			.then((agent) => {
				if (cancelled) return;
				setToolDiscoveryConfig({
					agentId,
					mode: agent.toolDiscoveryMode ?? "disabled",
					codeMode: agent.codeModeEnabled === true,
					sandboxIds: (agent.sandboxes ?? []).map(
						(sandbox) => sandbox.sandboxId,
					),
				});
			})
			.catch(() => {
				// The composer remains usable if this optional control cannot load.
			});
		return () => {
			cancelled = true;
		};
	}, [agentId]);

	const handleToolModeChange = (mode: ThreadToolMode | null) => {
		if (mode === resourceSettings.toolMode || !canChangeToolMode) return;
		onResourceSettingsChange({ ...resourceSettings, toolMode: mode });
		const label =
			mode === null
				? t("toolMode.agentDefault")
				: tModes(THREAD_TOOL_MODE_LABEL_KEYS[mode]);
		toast.success(t("toolMode.changed", { mode: label }));
	};

	const handleModelChange = async (modelId: string) => {
		if (configurationLocked) return;
		if (modelId === currentModel) {
			handleModelSelectorOpenChange(false);
			return;
		}
		setModelUpdatePending(true);
		try {
			await onModelChange?.(modelId);
			setModel(modelId);
			handleModelSelectorOpenChange(false);
		} catch (error) {
			toast.error(
				getApiErrorMessage(error, t("errors.modelChange")),
			);
		} finally {
			setModelUpdatePending(false);
		}
	};

	const handleEffortChange = async (effort: string | null) => {
		if (configurationLocked || effortUpdatePending) return;
		if (effort === validatedEffort) return;
		setEffortUpdatePending(true);
		try {
			await onEffortChange?.(effort);
		} catch (error) {
			toast.error(
				getApiErrorMessage(error, t("errors.effortChange")),
			);
		} finally {
			setEffortUpdatePending(false);
		}
	};

	const handleCodeModeChange = async (enabled: boolean) => {
		if (!canChangeToolMode || codeModeUpdatePending) return;
		setCodeModeUpdatePending(true);
		try {
			await onCodeModeChange?.(enabled);
		} catch (error) {
			toast.error(
				getApiErrorMessage(error, t("errors.codeModeChange")),
			);
		} finally {
			setCodeModeUpdatePending(false);
		}
	};

	const handleCredentialSourceConfigure = (source: ModelCredentialSource) => {
		if (!subscriptionTarget) return;
		if (source === "api_key" && !isAdmin) {
			toast.info(
				t("billing.askAdminForApiKey", {
					provider: subscriptionTarget.providerName,
				}),
			);
			return;
		}
		const params = new URLSearchParams(
			source === "api_key"
				? {
						tab: "models",
						provider: subscriptionTarget.provider,
						notice: "add-api-key",
					}
				: {
						tab: "profile",
						section: "connected-accounts",
						subscription: subscriptionTarget.subscription,
						notice: "connect-subscription",
					},
		);
		params.set("returnTo", `${window.location.pathname}${window.location.search}`);
		router.push(`/settings?${params.toString()}`);
	};

	const handleCredentialSourceChange = async (source: ModelCredentialSource) => {
		if (configurationLocked || credentialUpdatePending) return;
		if (source === effectiveCredentialSource) return;
		setCredentialUpdatePending(true);
		try {
			await onCredentialSourceChange?.(source);
		} catch (error) {
			toast.error(
				getApiErrorMessage(error, t("errors.billingChange")),
			);
		} finally {
			setCredentialUpdatePending(false);
		}
	};

	const groupedModels = useMemo(() => {
		const q = modelSearch.trim().toLowerCase();
		const filtered = q
			? models.filter(
					(m) =>
						m.name.toLowerCase().includes(q) ||
						m.chef.toLowerCase().includes(q),
				)
			: models;
		return filtered.reduce(
			(acc, model) => {
				acc[model.chef] = acc[model.chef] || [];
				acc[model.chef].push(model);
				return acc;
			},
			{} as Record<string, Model[]>,
		);
	}, [models, modelSearch]);

	const hasModelResults = Object.keys(groupedModels).length > 0;

	const handleModelSelectorOpenChange = (open: boolean) => {
		setModelSelectorOpen(open);
		if (!open) setModelSearch("");
	};

	useLayoutEffect(
		() => {
			mountedRef.current = true;
			return () => {
				mountedRef.current = false;
				if (draftRef.current !== null) {
					setThreadDraft(draftKey, draftRef.current);
					draftRef.current = null;
				}
				if (messageEditDraftRef.current !== null) {
					setThreadDraft(draftKey, messageEditDraftRef.current);
					messageEditDraftRef.current = null;
				}
			};
		},
		[draftKey, setThreadDraft],
	);

	const readDraft = controller.textInput.draftValue;
	useEffect(() => {
		if (appliedMessageEditRef.current === messageEditId) return;
		appliedMessageEditRef.current = messageEditId;
		if (messageEditId === null) {
			if (messageEditDraftRef.current !== null) {
				setThreadDraft(draftKey, messageEditDraftRef.current);
				messageEditDraftRef.current = null;
			}
			return;
		}
		messageEditDraftRef.current ??= readDraft(draftKey);
		setThreadDraft(draftKey, messageEditText);
		requestAnimationFrame(() => {
			const textarea = textareaRef.current;
			if (!textarea) return;
			textarea.focus();
			textarea.setSelectionRange(
				textarea.value.length,
				textarea.value.length,
			);
		});
	}, [draftKey, messageEditId, messageEditText, readDraft, setThreadDraft]);

	const cancelMessageEdit = () => {
		if (messageEditDraftRef.current !== null) {
			setThreadDraft(draftKey, messageEditDraftRef.current);
			messageEditDraftRef.current = null;
		}
		onEndMessageEdit?.();
	};

	useEffect(() => {
		setMobileOptionsOpen(false);
	}, [draftKey]);

	useEffect(() => {
		if (!initialFocusPendingRef.current || queueLoading) {
			return;
		}
		// Focusing on arrival would pop the on-screen keyboard over the thread.
		if (hasTouchKeyboard()) {
			initialFocusPendingRef.current = false;
			return;
		}

		const frame = requestAnimationFrame(() => {
			textareaRef.current?.focus({ preventScroll: true });
			initialFocusPendingRef.current = false;
		});
		return () => {
			cancelAnimationFrame(frame);
		};
	}, [queueLoading]);

	useEffect(() => {
		if (wasCompletedRef.current && !completed && !hasTouchKeyboard()) {
			requestAnimationFrame(() => {
				textareaRef.current?.focus({ preventScroll: true });
			});
		}
		wasCompletedRef.current = completed;
	}, [completed]);

	const submitMessage = async (message: PromptInputMessage) => {
		const hasText = Boolean("text" in message && message.text);
		const hasAttachments = Boolean("files" in message && message.files?.length);

		if (effectiveEditingId) {
			if (!hasText || hasAttachments || !onUpdateQueued) return;
			const submittedDraft = controller.textInput.draftIdentity();
			const draft = draftRef.current;
			setBusyId(effectiveEditingId);
			try {
				await onUpdateQueued(effectiveEditingId, message.text?.trim() ?? "");
				setEditingId(null);
				draftRef.current = null;
				const currentDraft = controller.textInput.draftIdentity();
				if (
					mountedRef.current &&
					activeDraftKeyRef.current === draftKey &&
					currentDraft.key === submittedDraft.key &&
					currentDraft.revision === submittedDraft.revision
				) {
					setThreadDraft(draftKey, draft ?? "");
				}
			} catch (error) {
				toast.error(
					getApiErrorMessage(error, t("errors.queueUpdate")),
				);
				throw error;
			} finally {
				setBusyId(null);
			}
			return;
		}
		if (messageEditId !== null && onSubmitMessageEdit) {
			if (!hasText) return;
			if (queueMode || directRunLockRef.current) {
				toast.error(t("messageEdit.busy"));
				throw new Error("A run is active on this conversation");
			}
			const submittedDraft = controller.textInput.draftIdentity();
			const draft = messageEditDraftRef.current;
			directRunLockRef.current = true;
			try {
				await onSubmitMessageEdit(
					messageEditId,
					await withInvokedSkills(message),
				);
			} catch (error) {
				toast.error(getApiErrorMessage(error, t("errors.send")));
				throw error;
			} finally {
				directRunLockRef.current = false;
			}
			messageEditDraftRef.current = null;
			const currentDraft = controller.textInput.draftIdentity();
			if (
				mountedRef.current &&
				activeDraftKeyRef.current === draftKey &&
				currentDraft.key === submittedDraft.key &&
				currentDraft.revision === submittedDraft.revision
			) {
				setThreadDraft(draftKey, draft ?? "");
			}
			onEndMessageEdit?.();
			return;
		}
		const sent = await withInvokedSkills(message);
		const enqueue = async () => {
			if (!(hasText || hasAttachments) || !onEnqueue) return;
			try {
				await onEnqueue(sent);
			} catch (error) {
				if (error instanceof DOMException && error.name === "AbortError") {
					throw error;
				}
				const apiError = toApiError(error);
				if (apiError.status === 401) {
					onQueueAuthorizationRequired?.();
					const body =
						apiError.body && typeof apiError.body === "object"
							? (apiError.body as Record<string, unknown>)
							: null;
					const authUrl = safeHttpUrl(body?.auth_url);
					if (authUrl) {
						const signInUrl = safeHttpUrl(body?.oauth_sign_in_url);
						const redirectMode =
							body?.oauth_redirect_mode === "loopback_manual"
								? "loopback_manual"
								: "hosted_callback";
						toast.error(
							t("errors.queueReconnect"),
							{
								action: {
									label: t("connect"),
									onClick: () => {
										startAuthorization({
											authUrl,
											redirectMode,
											signInUrl,
										});
									},
								},
							},
						);
						throw error;
					}
					setConnectDialogOpen(true);
				}
				toast.error(
					getApiErrorMessage(error, t("errors.queueAdd")),
				);
				throw error;
			}
		};
		if (queueMode || directRunLockRef.current) {
			await enqueue();
			return;
		}
		directRunLockRef.current = true;
		try {
			await onSubmit(sent);
		} catch (error) {
			if (error instanceof DOMException && error.name === "AbortError") {
				throw error;
			}
			// The session refused a second direct send while a run is still
			// active (the `queueMode` prop lagged behind): queue it instead.
			if (
				error instanceof DOMException &&
				error.name === "InvalidStateError" &&
				onEnqueue
			) {
				await enqueue();
				return;
			}
			toast.error(getApiErrorMessage(error, t("errors.send")));
			throw error;
		} finally {
			// `onSubmit` settles once the server has accepted the run (or
			// refused it), by which point `queueMode` reflects the active run,
			// so the lock can be released here as well as on the `status`
			// transition.
			directRunLockRef.current = false;
		}
	};

	const handleSubmit = (message: PromptInputMessage) => {
		if (
			!message ||
			queueLoading ||
			submissionDisabled ||
			completed ||
			modelUpdatePending ||
			preparingSubmission
		) {
			return;
		}
		const hasText = Boolean("text" in message && message.text);
		const hasAttachments = Boolean("files" in message && message.files?.length);
		if (!(hasText || hasAttachments)) return;
		if (hasAttachments && acceptsFiles === null) {
			toast.error(t("errors.fileSupportPending"));
			throw new Error("File support is still being checked");
		}
		if (!currentModel && models.length === 0) {
			if (!modelsInitialized) {
				toast.error(t("errors.modelsLoading"));
				throw new Error("Models are still loading");
			}
			toast.error(t("noModel.title"), {
				description: isAdmin
					? t("noModel.descriptionAdmin")
					: t("noModel.description"),
				action: isAdmin
					? {
							label: t("noModel.action"),
							onClick: () => {
								router.push(MODEL_SETTINGS_HREF);
							},
						}
					: undefined,
			});
			throw new Error("No model is set up for this workspace");
		}

		const submission = submitMessage(message);
		setPreparingSubmission(true);
		requestAnimationFrame(() => {
			textareaRef.current?.focus({ preventScroll: true });
		});
		return submission.finally(() => {
			setPreparingSubmission(false);
		});
	};

	useEffect(() => {
		if (status === "ready") {
			directRunLockRef.current = false;
		}
	}, [status]);

	const finishEditingLocally = () => {
		setEditingId(null);
		if (draftRef.current !== null) {
			setThreadDraft(draftKey, draftRef.current);
			draftRef.current = null;
		}
	};

	const beginEdit = (item: QueuedPrompt) => {
		if (controller.attachments.files.length > 0) {
			toast.error(t("errors.editWithAttachments"));
			return;
		}
		setBusyId(item.id);
		void (async () => {
			try {
				await onBeginQueuedEdit?.(item.id);
				if (
					!mountedRef.current ||
					activeDraftKeyRef.current !== draftKey
				) {
					if (onEndQueuedEdit) {
						await onEndQueuedEdit(item.id).catch(() => {});
					}
					return;
				}
				if (editingId === null) {
					draftRef.current = controller.textInput.draftValue(draftKey);
				}
				setThreadDraft(draftKey, item.text);
				setEditingId(item.id);
				requestAnimationFrame(() => {
					textareaRef.current?.focus();
				});
			} catch (error) {
				toast.error(
					getApiErrorMessage(error, t("errors.queueEditStart")),
				);
			} finally {
				setBusyId(null);
			}
		})();
	};

	const cancelEdit = () => {
		if (!effectiveEditingId) return;
		const id = effectiveEditingId;
		setBusyId(id);
		void (async () => {
			try {
				await onEndQueuedEdit?.(id);
				finishEditingLocally();
			} catch (error) {
				toast.error(
					getApiErrorMessage(error, t("errors.queueEditClose")),
				);
			} finally {
				setBusyId(null);
			}
		})();
	};

	useEffect(() => {
		if (!effectiveEditingId || !onBeginQueuedEdit) return;
		const timer = window.setInterval(() => {
			void onBeginQueuedEdit(effectiveEditingId).catch(() => {});
		}, 10_000);
		return () => {
			window.clearInterval(timer);
		};
	}, [effectiveEditingId, onBeginQueuedEdit]);

	useEffect(() => {
		if (
			editingId === null ||
			queuedPrompts.some((item) => item.id === editingId)
		) {
			return;
		}
		// The queue is an external server subscription; losing its item ends
		// the local editing session.
		const timeoutId = window.setTimeout(() => {
			setEditingId(null);
			setThreadDraft(draftKey, draftRef.current ?? "");
			draftRef.current = null;
			toast.info(t("queueStarted"));
		}, 0);
		return () => {
			window.clearTimeout(timeoutId);
		};
	}, [draftKey, editingId, queuedPrompts, setThreadDraft, t]);

	const removeQueued = async (id: string) => {
		setBusyId(id);
		try {
			await onRemoveQueued?.(id);
			if (editingId === id) finishEditingLocally();
		} catch (error) {
			toast.error(
				getApiErrorMessage(error, t("errors.queueRemove")),
			);
		} finally {
			setBusyId(null);
		}
	};

	const sendQueuedNow = async (id: string) => {
		setBusyId(id);
		try {
			await onSendQueuedNow?.(id);
			if (editingId === id) finishEditingLocally();
		} catch (error) {
			toast.error(
				getApiErrorMessage(error, t("errors.queueSendNow")),
			);
		} finally {
			setBusyId(null);
		}
	};

	const reorderQueued = async (orderedIds: string[]) => {
		try {
			await onReorderQueued?.(orderedIds);
		} catch (error) {
			toast.error(
				getApiErrorMessage(error, t("errors.queueReorder")),
			);
		}
	};

	useEffect(() => {
		// Only fetch if we don't have models yet
		if (models.length === 0) {
			fetchModels();
		}
	}, [fetchModels, models.length]);

	return (
		<>
			<div className={className}>
				<PromptQueue
					items={queuedPrompts}
					editingId={effectiveEditingId}
					busyId={busyId}
					onEdit={beginEdit}
					onSendNow={sendQueuedNow}
					sendNowDisabled={sendQueuedNowDisabled}
					onRemove={removeQueued}
					onReorder={reorderQueued}
				/>
				{noModelAvailable && !readOnlyModel && (
					<div
						role="alert"
						className="mb-2 flex items-center gap-2 rounded-lg border border-amber-400/40 bg-amber-500/[0.08] px-3 py-2 text-[12px] font-medium text-amber-800 dark:text-amber-200"
					>
						<TriangleAlertIcon className="size-3.5 shrink-0" />
						<span className="min-w-0 flex-1">
							{t("noModel.banner")}{" "}
							<span className="text-amber-800/70 dark:text-amber-200/70">
								{isAdmin
									? t("noModel.bannerAdmin")
									: t("noModel.description")}
							</span>
						</span>
						{isAdmin && (
							<Link
								href={MODEL_SETTINGS_HREF}
								className="shrink-0 whitespace-nowrap rounded-md px-2 py-1 font-semibold transition-colors hover:bg-amber-500/15"
							>
								{t("noModel.action")}
							</Link>
						)}
					</div>
				)}
				{effectiveEditingId && (
					<div className="mb-2 flex items-center gap-2 rounded-lg border border-sky-400/35 bg-sky-500/[0.07] px-3 py-2 text-[12px] font-medium text-sky-700 dark:text-sky-300">
						<span className="size-1.5 rounded-full bg-sky-500" />
						{t("editing.title")}
						<span className="flex-1 text-sky-700/65 dark:text-sky-300/65">
							{t("editing.hint")}
						</span>
						<button
							type="button"
							onClick={cancelEdit}
							className="flex size-6 cursor-pointer items-center justify-center rounded-md transition-colors hover:bg-sky-500/10"
							aria-label={t("editing.cancel")}
						>
							<XIcon className="size-3.5" />
						</button>
					</div>
				)}
				{messageEditId !== null && !effectiveEditingId && (
					<div className="mb-2 flex items-center gap-2 rounded-lg border border-sky-400/35 bg-sky-500/[0.07] px-3 py-2 text-[12px] font-medium text-sky-700 dark:text-sky-300">
						<PencilIcon className="size-3.5 shrink-0" />
						{t("messageEdit.title")}
						<span className="min-w-0 flex-1 truncate text-sky-700/65 dark:text-sky-300/65">
							{t("messageEdit.hint")}
						</span>
						<button
							type="button"
							onClick={cancelMessageEdit}
							className="flex size-6 cursor-pointer items-center justify-center rounded-md transition-colors hover:bg-sky-500/10"
							aria-label={t("messageEdit.cancel")}
						>
							<XIcon className="size-3.5" />
						</button>
					</div>
				)}
				<div className="relative">
				{mobileOptionsOpen && (
					<button
						type="button"
						aria-label={t("options.close")}
						className="fixed inset-0 z-40 bg-black/25 backdrop-blur-[1px] md:hidden"
						onClick={() => {
							setMobileOptionsOpen(false);
						}}
					/>
				)}
				{slashOpen && (
					<div className="absolute right-0 bottom-full left-0 z-50 mb-2">
						<SkillCommandMenu
							commands={slashCommands}
							query={slash.query}
							loading={skillCatalog.loading}
							activeIndex={activeSlashIndex}
							onActiveIndexChange={setSlashActiveIndex}
							onPick={pickSkill}
						/>
					</div>
				)}
				<PromptInput
					globalDrop
					multiple
					maxFiles={10}
					disableAttachments={effectiveEditingId !== null || completed}
					inert={completed ? true : undefined}
					attachmentsDisabledMessage={
						effectiveEditingId
							? t("editing.attachmentsLocked")
							: undefined
					}
					onError={(error) => {
						toast.error(error.message);
					}}
					onSubmit={handleSubmit}
					className={cn(
					"transition-all duration-200 md:min-h-[116px]",
					// Harnesst composer (design kit 09): 16px radius, 2px #DDD2C1
					// border → brand on focus, depth from the composer shadow.
					// Mobile: one pill row of options button, text and send.
					"[&>[data-slot=input-group]]:!grid",
					"[&>[data-slot=input-group]]:grid-cols-[auto_minmax(0,1fr)_auto]",
					"[&>[data-slot=input-group]]:items-end",
					"[&>[data-slot=input-group]]:gap-x-1",
					"[&>[data-slot=input-group]]:p-1.5",
					"md:[&>[data-slot=input-group]]:!flex",
					"md:[&>[data-slot=input-group]]:!flex-col",
					"md:[&>[data-slot=input-group]]:gap-x-0",
					"md:[&>[data-slot=input-group]]:p-0",
					"[&>[data-slot=input-group]]:rounded-[26px]",
					"md:[&>[data-slot=input-group]]:rounded-2xl",
					"[&>[data-slot=input-group]]:border",
					"md:[&>[data-slot=input-group]]:border-2",
					"[&>[data-slot=input-group]]:border-input",
					"[&>[data-slot=input-group]]:bg-card",
					"[&>[data-slot=input-group]]:shadow-composer",
					"[&>[data-slot=input-group]]:transition-colors",
					effectiveEditingId || messageEditId !== null
						? "[&>[data-slot=input-group]]:border-sky-400/65 [&>[data-slot=input-group]:focus-within]:border-sky-500"
						: "[&>[data-slot=input-group]:focus-within]:border-brand",
					// Remove default focus ring
					"[&>[data-slot=input-group]]:has-[[data-slot=input-group-control]:focus-visible]:ring-0",
				)}
				>
				<PromptInputAttachments className="order-0 col-span-full w-full justify-start px-1.5 pt-1.5 pb-1 md:px-[18px] md:pt-4 md:pb-0">
					{(attachment) => <PromptInputAttachment data={attachment} />}
				</PromptInputAttachments>
				{invokedSkills.length > 0 && (
					<div className="order-0 col-span-full flex w-full flex-wrap gap-1.5 px-1.5 pt-1.5 md:px-[18px] md:pt-3">
						{invokedSkills.map((skill) => (
							<span
								key={skill.id}
								className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-border bg-muted/50 py-0.5 pr-0.5 pl-2 text-xs font-medium"
							>
								<ScrollTextIcon className="size-3.5 shrink-0 text-muted-foreground" />
								<span className="truncate">{skill.name}</span>
								<button
									type="button"
									className="flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
									aria-label={t("removeSkill", { name: skill.name })}
									onClick={() => {
										controller.textInput.setInput(
											removeInvocation(promptText, skill.name),
										);
										textareaRef.current?.focus();
									}}
								>
									<XIcon className="size-3" />
								</button>
							</span>
						))}
					</div>
				)}
				<PromptInputBody>
					<PromptInputTextarea
						ref={textareaRef}
						disabled={queueLoading || completed}
						role={slashOpen ? "combobox" : undefined}
						aria-expanded={slashOpen ? true : undefined}
						aria-controls={slashOpen ? "skill-command-menu" : undefined}
						aria-activedescendant={
							slashOpen && slashCommands[activeSlashIndex]
								? `skill-command-${slashCommands[activeSlashIndex].id}`
								: undefined
						}
						onSelect={(event) => {
							setCaret(event.currentTarget.selectionStart);
						}}
						onChange={(event) => {
							const { value, selectionStart } = event.currentTarget;
							setCaret(selectionStart);
							setSlashActiveIndex(0);
							if (!findSlashQuery(value, selectionStart)) {
								setDismissedSlashStart(null);
							}
						}}
						onFocus={(event) => {
							setCaret(event.currentTarget.selectionStart);
						}}
						onBlur={() => {
							setCaret(null);
						}}
						onKeyDown={(event) => {
							if (slashOpen && !event.nativeEvent.isComposing) {
								const count = slashCommands.length;
								if (event.key === "ArrowDown" || event.key === "ArrowUp") {
									event.preventDefault();
									if (count > 0) {
										const step = event.key === "ArrowDown" ? 1 : -1;
										setSlashActiveIndex(
											(activeSlashIndex + step + count) % count,
										);
									}
									return;
								}
								if (
									(event.key === "Enter" && !event.shiftKey) ||
									event.key === "Tab"
								) {
									const command = slashCommands[activeSlashIndex];
									if (command) {
										event.preventDefault();
										pickSkill(command);
										return;
									}
								}
								if (event.key === "Escape") {
									event.preventDefault();
									setDismissedSlashStart(slash.start);
									return;
								}
							}
							// Escape leaves edit mode without saving: the lease is
							// released and the pre-edit draft comes back.
							if (event.key !== "Escape") return;
							if (effectiveEditingId) {
								event.preventDefault();
								cancelEdit();
							} else if (messageEditId !== null) {
								event.preventDefault();
								cancelMessageEdit();
							}
						}}
						placeholder={
							agentName ? t("placeholder.reply", { name: agentName }) : t("placeholder.default")
						}
						className={cn(
							// Mobile: 24px lines, so 136px caps the text at five lines.
							// The placeholder stays on one line: an empty field is sized
							// from it and would otherwise grow and sit off center.
							"order-2 min-h-10 max-h-[136px] min-w-0 px-1 py-2 text-base font-medium leading-6",
							"placeholder:overflow-hidden placeholder:text-ellipsis placeholder:whitespace-nowrap",
							"md:order-none md:min-h-16 md:max-h-48 md:px-[18px] md:pt-4 md:pb-2 md:text-[15px] md:leading-relaxed",
							"md:placeholder:whitespace-normal",
							"text-foreground",
							"placeholder:text-meta dark:placeholder:text-panel-dim",
						)}
					/>
				</PromptInputBody>
				<PromptInputFooter className="max-md:contents md:items-end md:gap-x-2 md:gap-y-1.5 md:px-3 md:pt-0 md:pb-3">
					<button
						type="button"
						aria-controls="mobile-chat-options"
						aria-expanded={mobileOptionsOpen}
						aria-label={t("options.open")}
						onClick={() => {
							setMobileOptionsOpen((open) => !open);
						}}
						className="order-1 flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-subtle transition-colors hover:bg-hover hover:text-foreground md:hidden dark:text-panel-body dark:hover:bg-white/10"
					>
						<PlusIcon
							className={cn(
								"size-5 transition-transform duration-200",
								mobileOptionsOpen && "rotate-45",
							)}
						/>
					</button>
					<PromptInputTools
						id="mobile-chat-options"
						aria-label={t("options.title")}
						aria-modal={mobileOptionsOpen ? true : undefined}
						role={mobileOptionsOpen ? "dialog" : "toolbar"}
						className={cn(
							"min-w-0 flex-1 flex-wrap items-center gap-1.5",
							"max-md:fixed max-md:inset-x-3 max-md:bottom-[calc(env(safe-area-inset-bottom)+4.75rem)] max-md:z-50",
							"max-md:flex-col max-md:flex-nowrap max-md:items-stretch max-md:gap-0.5",
							"max-md:max-h-[min(70dvh,32rem)] max-md:overflow-y-auto max-md:overscroll-contain",
							"max-md:rounded-3xl max-md:border max-md:border-border max-md:bg-card max-md:p-2 max-md:shadow-[0_24px_64px_-18px_rgba(0,0,0,0.45)]",
							!mobileOptionsOpen && "max-md:hidden",
						)}
					>
						<div className="order-0 flex items-center justify-between py-1 pr-1 pl-2.5 md:hidden">
							<span className="text-[15px] font-semibold text-foreground">
								{t("options.title")}
							</span>
							<button
								type="button"
								aria-label={t("options.close")}
								onClick={() => {
									setMobileOptionsOpen(false);
								}}
								className="flex size-9 cursor-pointer items-center justify-center rounded-full text-meta transition-colors hover:bg-hover hover:text-foreground dark:hover:bg-white/10"
							>
								<XIcon className="size-[18px]" />
							</button>
						</div>
						<PromptInputAddAttachmentButton
							disabled={effectiveEditingId !== null}
							onClickCapture={() => {
								setMobileOptionsOpen(false);
							}}
							aria-label={t("addFiles")}
							title={t("addFiles")}
							className={cn(
								composerPillClass,
								"w-[34px] px-0 text-subtle dark:text-panel-body",
								mobileOptionRowClass,
								"max-md:order-1",
							)}
						>
							<PaperclipIcon className="size-4" />
							<MobileOptionLabel>{t("addFiles")}</MobileOptionLabel>
						</PromptInputAddAttachmentButton>
						{conversationStats && (
							<Dialog
								open={statsDialogOpen}
								onOpenChange={handleStatsDialogOpenChange}
							>
								<DialogTrigger asChild>
									<PromptInputButton
										aria-label={t("stats.title")}
										title={t("stats.title")}
										className={cn(
											composerPillClass,
											"w-[34px] cursor-pointer px-0 text-subtle dark:text-panel-body",
											mobileOptionRowClass,
											"max-md:order-6",
										)}
									>
										<ChartNoAxesColumnIncreasingIcon className="size-3.5" />
										<MobileOptionLabel>{t("stats.title")}</MobileOptionLabel>
									</PromptInputButton>
								</DialogTrigger>
								<DialogContent className="max-h-[85vh] gap-0 overflow-y-auto sm:max-w-[600px]">
									<DialogTitle>{t("stats.title")}</DialogTitle>
									<DialogDescription className="mt-1.5">
										{t("stats.description")}
									</DialogDescription>

									{statsLoading ? (
										<div
											className="flex min-h-48 items-center justify-center gap-2 text-[13px] text-meta dark:text-panel-dim"
											aria-live="polite"
										>
											<Loader2 className="size-4 animate-spin" />
											{t("stats.loading")}
										</div>
									) : (
										<>
											<div className="mt-5 grid grid-cols-3 gap-2.5">
										<ConversationStat
											label={t("stats.totalTokens")}
											value={
												conversationStats.hasUsage
													? conversationStats.totalTokens
													: null
											}
											primary
										/>
										<ConversationStat
											label={t("stats.inputTokens")}
											value={
												conversationStats.hasUsage
													? conversationStats.inputTokens
													: null
											}
										/>
										<ConversationStat
											label={t("stats.outputTokens")}
											value={
												conversationStats.hasUsage
													? conversationStats.outputTokens
													: null
											}
										/>
									</div>

									{conversationStats.hasUsage && (
										<>
											<div className="mt-5">
												<h3 className="text-[12px] font-semibold text-foreground">
													{t("stats.contextLoading")}
												</h3>
												<p className="mt-1 text-[11.5px] leading-[1.5] text-meta dark:text-panel-dim">
													{t("stats.contextLoadingHint")}
												</p>
											</div>
											<div className="mt-3 grid grid-cols-3 gap-2.5">
												<ConversationStat
													label={t("stats.initialInput")}
													value={conversationStats.initialInputTokens}
												/>
												<ConversationStat
													label={t("stats.laterInput")}
													value={conversationStats.laterInputTokens}
												/>
												<ConversationStat
													label={t("stats.inputAfterTools")}
													value={conversationStats.afterToolInputTokens}
												/>
											</div>

											<div className="mt-4 rounded-[8px] bg-hover px-3 py-2.5 text-[11.5px] leading-[1.55] text-meta dark:bg-white/5 dark:text-panel-dim">
												{t.rich("stats.toolsCounting", {
													strong: (chunks) => (
														<span className="font-semibold text-body dark:text-panel-body">
															{chunks}
														</span>
													),
												})}
											</div>

											<div className="mt-5">
												<h3 className="text-[12px] font-semibold text-foreground">
													{t("stats.inputByCall")}
												</h3>
												<p className="mt-1 text-[11.5px] leading-[1.5] text-meta dark:text-panel-dim">
													{t("stats.inputByCallHint")}
												</p>
											</div>
											<div className="mt-3 max-h-52 overflow-y-auto rounded-[10px] border border-border">
												{conversationStats.calls.map((call, index) => (
													<ConversationTokenCallRow
														key={call.number}
														call={call}
														last={index === conversationStats.calls.length - 1}
													/>
												))}
											</div>
										</>
									)}

									<div className="mt-5 overflow-hidden rounded-[10px] border border-border">
										<ConversationStatRow
											label={t("stats.messages")}
											value={conversationStats.messageCount}
										/>
										<ConversationStatRow
											label={t("stats.yourMessages")}
											value={conversationStats.userMessages}
										/>
										<ConversationStatRow
											label={t("stats.assistantMessages")}
											value={conversationStats.assistantMessages}
										/>
										<ConversationStatRow
											label={t("stats.modelCalls")}
											value={conversationStats.modelCalls}
										/>
										<ConversationStatRow
											label={t("stats.toolCalls")}
											value={conversationStats.toolCalls}
											last={
												conversationStats.cachedInputTokens === 0 &&
												conversationStats.reasoningTokens === 0
											}
										/>
										{conversationStats.cachedInputTokens > 0 && (
											<ConversationStatRow
												label={t("stats.cachedInputTokens")}
												value={conversationStats.cachedInputTokens}
												last={conversationStats.reasoningTokens === 0}
											/>
										)}
										{conversationStats.reasoningTokens > 0 && (
											<ConversationStatRow
												label={t("stats.reasoningTokens")}
												value={conversationStats.reasoningTokens}
												last
											/>
										)}
									</div>

											{!conversationStats.hasUsage && (
												<p className="mt-4 rounded-[8px] bg-hover px-3 py-2.5 text-[12px] leading-[1.5] text-meta dark:bg-white/5 dark:text-panel-dim">
													{t("stats.noUsage")}
												</p>
											)}
										</>
									)}
								</DialogContent>
							</Dialog>
						)}
						{contextWindowUsage && (
							<Popover>
								<PopoverTrigger asChild>
									<PromptInputButton
										aria-label={t("contextUsage")}
										title={t("contextUsage")}
										className={cn(
											composerPillClass,
											"cursor-pointer px-2.5 text-subtle dark:text-panel-body",
											mobileOptionRowClass,
											"max-md:order-6",
										)}
									>
										<ContextRing percent={contextWindowUsage.percent} />
										<MobileOptionLabel>{t("context")}</MobileOptionLabel>
										<span
											className={cn(
												mobileOptionValueClass,
												"font-mono text-[12px]",
											)}
										>
											{contextGaugeLabel(contextWindowUsage, locale)}
										</span>
									</PromptInputButton>
								</PopoverTrigger>
								<PopoverContent align="start" side="top">
									<ContextUsagePanel
										usage={contextWindowUsage}
										modelName={selectedModelData?.name}
										effortLabel={
											effortLevels.length > 0 ? effortPillLabel : undefined
										}
										toolModeLabel={
											effectiveThreadToolMode
												? tModes(THREAD_TOOL_MODE_LABEL_KEYS[effectiveThreadToolMode])
												: undefined
										}
									/>
								</PopoverContent>
							</Popover>
						)}
						<ConnectButton
							needsAttention={
								enabledDisconnectedServers.length > 0 ||
								resourceWarning !== null
							}
							onClick={() => {
								setConnectDialogOpen(true);
							}}
						/>
						{readOnlyModel ? (
							<PromptInputButton
								disabled
								className={cn(
									composerPillClass,
									"min-w-0 max-w-52",
									mobileOptionRowClass,
									"max-md:order-2",
								)}
							>
								{selectedModelData?.chefSlug ? (
									<ModelSelectorLogo provider={selectedModelData.chefSlug} />
								) : (
									<BoxIcon className="hidden max-md:block" />
								)}
								<MobileOptionLabel>{t("model.label")}</MobileOptionLabel>
								{selectedModelData?.name && (
									<span className={mobileOptionValueClass}>
										{selectedModelData.name}
									</span>
								)}
							</PromptInputButton>
						) : (
							<Dialog
								open={modelSelectorOpen}
								onOpenChange={handleModelSelectorOpenChange}
							>
								<DialogTrigger asChild>
									<PromptInputButton
										disabled={modelUpdatePending || configurationLocked}
										className={cn(
											composerPillClass,
											"min-w-0 max-w-52 cursor-pointer",
											mobileOptionRowClass,
											"max-md:order-2",
										)}
									>
										{selectedModelData ? (
											<>
												<ModelSelectorLogo
													provider={selectedModelData.chefSlug}
												/>
												<MobileOptionLabel>{t("model.label")}</MobileOptionLabel>
												<span className={mobileOptionValueClass}>
													{selectedModelData.name}
												</span>
											</>
										) : (
											<>
												<BoxIcon className="hidden max-md:block" />
												<MobileOptionLabel>{t("model.label")}</MobileOptionLabel>
												<span
													className={cn(
														mobileOptionValueClass,
														"text-meta dark:text-panel-dim",
													)}
												>
													{t("model.select")}
												</span>
											</>
										)}
										<ChevronRightIcon className={mobileOptionChevronClass} />
									</PromptInputButton>
								</DialogTrigger>
								<DialogContent
									className="max-h-[calc(100dvh-2rem)] gap-0 overflow-hidden! p-0 sm:max-w-[400px]"
									onKeyDown={handleKeyboardListNavigation}
								>
									<div className="px-5 pt-5 pb-4 sm:px-6 sm:pt-6">
										<DialogTitle>{t("model.dialogTitle")}</DialogTitle>
										<DialogDescription className="mt-1.5">
											{t("model.dialogDescription")}
										</DialogDescription>
									</div>

									<div className="px-5 pb-3 sm:px-6">
										<SearchBar
											placeholder={t("model.search")}
											value={modelSearch}
											onChange={setModelSearch}
										/>
									</div>

									<div
										role="listbox"
										className="max-h-[min(55vh,420px)] overflow-auto px-3 pb-4 [scrollbar-width:none] sm:px-4 sm:pb-5 [&::-webkit-scrollbar]:hidden"
									>
										{noModelAvailable ? (
											<div className="flex flex-col items-center gap-3 px-4 py-8 text-center text-[13px] text-meta dark:text-panel-dim">
												<p>
													{t("noModel.banner")}
													<br />
													{isAdmin
														? t("noModel.bannerAdmin")
														: t("noModel.description")}
												</p>
												{isAdmin && (
													<Link
														href={MODEL_SETTINGS_HREF}
														onClick={() => {
															handleModelSelectorOpenChange(false);
														}}
														className="shrink-0 whitespace-nowrap rounded-full bg-primary px-4 py-2 text-[12.5px] font-semibold text-primary-foreground transition-opacity hover:opacity-90"
													>
														{t("noModel.action")}
													</Link>
												)}
											</div>
										) : !hasModelResults ? (
											<div className="px-4 py-8 text-center text-[13px] text-meta dark:text-panel-dim">
												{t("model.empty")}
											</div>
										) : (
											Object.entries(groupedModels).map(
												([chefName, chefModels]) => (
													<div key={chefName} className="px-2 pt-2">
														<div className="px-3 pb-1.5 text-[10px] font-semibold text-meta dark:text-panel-dim">
															{chefName}
														</div>
														<div className="flex flex-col gap-0.5">
															{chefModels.map((m) => {
																const isActive = currentModel === m.id;
																return (
																	<button
																		key={m.id}
																		type="button"
																		role="option"
																		data-keyboard-option="true"
																		aria-selected={isActive}
																		disabled={
																			modelUpdatePending || configurationLocked
																		}
																		onClick={() => {
																			void handleModelChange(m.id);
																		}}
																		className={cn(
																			"flex w-full items-center gap-3 px-3 py-2.5 rounded-lg cursor-pointer transition-colors text-left outline-none focus-visible:bg-hover focus-visible:ring-2 focus-visible:ring-brand/35 dark:focus-visible:bg-white/5",
																			"text-[13.5px] font-medium text-foreground",
																			isActive
																				? "bg-hover dark:bg-white/10"
																				: "hover:bg-hover dark:hover:bg-white/5",
																		)}
																	>
																		<ModelSelectorLogo provider={m.chefSlug} />
																		<span className="flex-1 truncate">
																			{m.name}
																		</span>
																		{isActive && (
																			<CheckIcon
																				className="ml-auto size-4 shrink-0 text-brand"
																				strokeWidth={3}
																			/>
																		)}
																	</button>
																);
															})}
														</div>
													</div>
												),
											)
										)}
									</div>
									{isAdmin && !noModelAvailable && (
										<div className="border-t border-hairline px-3 py-2 sm:px-4 dark:border-white/10">
											<Link
												href={MODEL_SETTINGS_HREF}
												onClick={() => {
													handleModelSelectorOpenChange(false);
												}}
												className="flex items-center gap-3 rounded-lg px-5 py-2.5 text-[13px] font-medium text-meta outline-none transition-colors hover:bg-hover hover:text-foreground focus-visible:bg-hover focus-visible:ring-2 focus-visible:ring-brand/35 dark:text-panel-dim dark:hover:bg-white/5 dark:hover:text-panel-button dark:focus-visible:bg-white/5"
											>
												<CpuIcon className="size-4 shrink-0" />
												<span className="flex-1">{t("model.configure")}</span>
												<ChevronRightIcon className="size-4 shrink-0" />
											</Link>
										</div>
									)}
								</DialogContent>
							</Dialog>
						)}
						{readOnlyEffort
							? // Show a stored explicit effort while keeping it immutable.
								validatedEffort && (
									<PromptInputButton
										disabled
										className={cn(
											composerPillClass,
											mobileOptionRowClass,
											"max-md:order-3",
										)}
									>
										<BrainIcon className="size-3.5" />
										<MobileOptionLabel>{t("effort.label")}</MobileOptionLabel>
										<span className={mobileOptionValueClass}>
											{effortLabel(validatedEffort)}
										</span>
									</PromptInputButton>
								)
							: effortLevels.length > 0 && (
									<DropdownMenu
										align="start"
										side="top"
										className={composerMenuClass}
										items={[
											{ sectionLabel: t("effort.section") },
											{
												label: effortDefault
													? t("effort.default", { effort: effortLabel(effortDefault) })
													: t("effortAuto"),
												active: !validatedEffort,
												onClick: () => {
													void handleEffortChange(null);
												},
											},
											...effortLevels.map((level) => ({
												label: effortLabel(level),
												active: validatedEffort === level,
												onClick: () => {
													void handleEffortChange(level);
												},
											})),
										]}
										trigger={
											<PromptInputButton
												disabled={configurationLocked || effortUpdatePending}
												className={cn(
													composerPillClass,
													"cursor-pointer",
													mobileOptionRowClass,
													"max-md:order-3",
												)}
											>
												<BrainIcon className="size-3.5" />
												<MobileOptionLabel>{t("effort.label")}</MobileOptionLabel>
												<span className={mobileOptionValueClass}>
													{effortPillLabel}
												</span>
												<ChevronRightIcon className={mobileOptionChevronClass} />
											</PromptInputButton>
										}
									/>
								)}
						{showCredentialSwitch && (
							<CredentialSourceSwitch
								value={effectiveCredentialSource}
								available={credentialSources}
								providerName={subscriptionTarget.providerName}
								subscriptionName={subscriptionTarget.subscriptionName}
								canConfigureApiKey={isAdmin}
								disabled={configurationLocked || credentialUpdatePending}
								pending={credentialUpdatePending}
								onChange={(source) => {
									void handleCredentialSourceChange(source);
								}}
								onConfigure={handleCredentialSourceConfigure}
							/>
						)}
						{effectiveThreadToolMode && (
							<DropdownMenu
								align="start"
								side="top"
								className={cn(composerMenuClass, "w-[430px]")}
								itemClassName="py-[9px]"
								items={[
									{ sectionLabel: t("toolMode.label") },
									{
										label: agentDefaultThreadToolMode
											? t("toolMode.agentDefaultWithMode", {
													mode: tModes(THREAD_TOOL_MODE_LABEL_KEYS[agentDefaultThreadToolMode]),
												})
											: t("toolMode.agentDefault"),
										description: t("toolMode.descriptions.agentDefault"),
										active: resourceSettings.toolMode === null,
										onClick: () => {
											handleToolModeChange(null);
										},
									},
									{ separator: true },
									{ sectionLabel: t("toolMode.usesSelections") },
									{
										label: tModes("eager"),
										description: t("toolMode.descriptions.eager"),
										active: resourceSettings.toolMode === "eager",
										onClick: () => {
											handleToolModeChange("eager");
										},
									},
									{
										label: tModes("precision"),
										description: t("toolMode.descriptions.precision"),
										active: resourceSettings.toolMode === "precision",
										onClick: () => {
											handleToolModeChange("precision");
										},
									},
									{ separator: true },
									{ sectionLabel: t("toolMode.overridesSelections") },
									{
										label: tModes("noTools"),
										description: t("toolMode.descriptions.noTools"),
										active: resourceSettings.toolMode === "no_tools",
										onClick: () => {
											handleToolModeChange("no_tools");
										},
									},
									{
										label: tModes("lazy"),
										description: t("toolMode.descriptions.lazy"),
										active: resourceSettings.toolMode === "lazy",
										onClick: () => {
											handleToolModeChange("lazy");
										},
									},
									{
										label: tModes("forceAll"),
										description: t("toolMode.descriptions.forceAll"),
										active: resourceSettings.toolMode === "force_all",
										onClick: () => {
											handleToolModeChange("force_all");
										},
									},
								]}
								trigger={
									<PromptInputButton
										disabled={
											resourceSettingsSaving || !canChangeToolMode
										}
										aria-label={t("toolMode.current", {
											mode: tModes(THREAD_TOOL_MODE_LABEL_KEYS[effectiveThreadToolMode]),
										})}
										title={
											canChangeToolMode
												? resourceSettings.toolMode === null
													? t("toolMode.currentDefault", {
															mode: tModes(THREAD_TOOL_MODE_LABEL_KEYS[effectiveThreadToolMode]),
														})
													: t("toolMode.current", {
															mode: tModes(THREAD_TOOL_MODE_LABEL_KEYS[effectiveThreadToolMode]),
														})
												: readOnlyModel
													? t("readOnly")
													: t("waitForRun")
										}
										className={cn(
											composerPillClass,
											"cursor-pointer",
											mobileOptionRowClass,
											"max-md:order-4",
										)}
									>
										{resourceSettingsSaving ? (
											<Loader2 className="size-3.5 animate-spin" />
										) : (
											<CpuIcon className="size-3.5" />
										)}
										<MobileOptionLabel>{t("toolMode.label")}</MobileOptionLabel>
										<span className={mobileOptionValueClass}>
											{tModes(THREAD_TOOL_MODE_LABEL_KEYS[effectiveThreadToolMode])}
										</span>
										<ChevronRightIcon className={mobileOptionChevronClass} />
									</PromptInputButton>
								}
							/>
						)}
						{showCodeModeSwitch && (
							<CodeModeSwitch
								enabled={codeModeEnabled && codeModeSandboxOn}
								disabled={
									!canChangeToolMode ||
									codeModeUpdatePending ||
									!codeModeSandboxOn
								}
								pending={codeModeUpdatePending}
								hint={
									!codeModeSandboxOn
										? t("codeMode.needsSandbox")
										: readOnlyModel
											? t("readOnly")
											: configurationLocked
												? t("waitForRun")
												: t("codeMode.hint")
								}
								onChange={(enabled) => {
									void handleCodeModeChange(enabled);
								}}
							/>
						)}
					</PromptInputTools>
					<div className="order-3 flex h-10 shrink-0 items-center justify-end gap-1.5 md:order-none md:h-auto">
						{status === "streaming" && stop && (
							<StopButton stop={stop} stopping={stopping} />
						)}
						<SubmitButton
							disabled={
								queueLoading ||
								submissionDisabled ||
								completed ||
								modelUpdatePending ||
								preparingSubmission
							}
						/>
					</div>
				</PromptInputFooter>
				</PromptInput>
				{completed && (
					<div className="absolute inset-0 z-10 flex items-center justify-center rounded-2xl bg-card/72 backdrop-blur-[1px]">
						<button
							type="button"
							disabled={reopening}
							onClick={() => {
								onReopen?.();
							}}
							className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-full bg-primary px-4 py-2 text-[13px] font-semibold text-primary-foreground shadow-submit transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-60"
						>
							{reopening && <Loader2 className="size-3.5 animate-spin" />}
							{reopening ? t("reopening") : t("reopen")}
						</button>
					</div>
				)}
				</div>
			</div>
			<ConnectServersDialog
				open={connectDialogOpen}
				onOpenChange={setConnectDialogOpen}
				agentId={agentId}
				disconnectedServers={disconnectedServers}
				onConnectionChange={async () => {
					await onAllConnected?.();
				}}
				toolMode={effectiveThreadToolMode}
				resourceSettings={resourceSettings}
				onResourceSettingsChange={onResourceSettingsChange}
				resourceSettingsSaving={
					resourceSettingsSaving || preparingSubmission
				}
				resourceWarning={resourceWarning}
			/>
		</>
	);
};

const useFormatStat = () => {
	const t = useTranslations("chat.composer.stats");
	const locale = useLocale();
	return (value: number | null) =>
		value === null ? t("notAvailable") : new Intl.NumberFormat(locale).format(value);
};

const ConversationStat = ({
	label,
	value,
	primary = false,
}: {
	label: string;
	value: number | null;
	primary?: boolean;
}) => {
	const formatStat = useFormatStat();
	return (
	<div
		className={cn(
			"rounded-[10px] border px-3 py-3",
			primary
				? "border-border bg-hover dark:border-white/10 dark:bg-white/10"
				: "border-border bg-card",
		)}
	>
		<div
			className={cn(
				"font-mono text-[18px] font-semibold tracking-[-0.03em]",
				primary ? "text-foreground dark:text-foreground" : "text-foreground",
			)}
		>
			{formatStat(value)}
		</div>
		<div className="mt-1 text-[10.5px] font-medium leading-tight text-meta dark:text-panel-dim">
			{label}
		</div>
	</div>
	);
};

const ConversationStatRow = ({
	label,
	value,
	last = false,
}: {
	label: string;
	value: number;
	last?: boolean;
}) => {
	const formatStat = useFormatStat();
	return (
	<div
		className={cn(
			"flex items-center justify-between px-3.5 py-2.5",
			!last && "border-b border-hairline dark:border-white/5",
		)}
	>
		<span className="text-[12.5px] font-medium text-body dark:text-panel-body">
			{label}
		</span>
		<span className="font-mono text-[12px] font-semibold text-foreground">
			{formatStat(value)}
		</span>
	</div>
	);
};

const ConversationTokenCallRow = ({
	call,
	last = false,
}: {
	call: {
		number: number;
		phase: "initial" | "follow-up" | "after-tools";
		inputTokens: number;
		outputTokens: number;
		totalTokens: number;
	};
	last?: boolean;
}) => {
	const t = useTranslations("chat.composer.stats");
	const formatStat = useFormatStat();
	const phaseLabel = {
		initial: t("phases.initial"),
		"follow-up": t("phases.followUp"),
		"after-tools": t("phases.afterTools"),
	}[call.phase];

	return (
		<div
			className={cn(
				"flex items-center justify-between gap-4 px-3.5 py-2.5",
				!last && "border-b border-hairline dark:border-white/5",
			)}
		>
			<div className="min-w-0">
				<div className="text-[12.5px] font-medium text-body dark:text-panel-body">
					{t("call", { number: call.number })}
				</div>
				<div className="mt-0.5 text-[10.5px] text-meta dark:text-panel-dim">
					{phaseLabel}
				</div>
			</div>
			<div className="shrink-0 text-right">
				<div className="font-mono text-[12px] font-semibold text-foreground">
					{t("callInput", { tokens: formatStat(call.inputTokens) })}
				</div>
				<div className="mt-0.5 font-mono text-[10.5px] text-meta dark:text-panel-dim">
					{t("callOutput", {
						output: formatStat(call.outputTokens),
						total: formatStat(call.totalTokens),
					})}
				</div>
			</div>
		</div>
	);
};

const SubmitButton = ({ disabled = false }: { disabled?: boolean }) => {
	const controller = usePromptInputController();
	const input = controller.textInput.value;
	const hasContent =
		Boolean(input.trim()) || controller.attachments.files.length > 0;
	const isDisabled = disabled || !hasContent;

	return (
		<button
			type="submit"
			disabled={isDisabled}
			className={cn(
				"flex size-[38px] items-center justify-center rounded-full transition-all",
				isDisabled
					? "cursor-not-allowed bg-hover text-ghost dark:bg-white/5 dark:text-panel-dim"
					: "cursor-pointer bg-primary text-primary-foreground shadow-submit hover:opacity-90",
			)}
		>
			<svg
				width="20"
				height="20"
				viewBox="0 0 20 20"
				fill="currentColor"
				xmlns="http://www.w3.org/2000/svg"
			>
				<path d="M8.99992 16V6.41407L5.70696 9.70704C5.31643 10.0976 4.68342 10.0976 4.29289 9.70704C3.90237 9.31652 3.90237 8.6835 4.29289 8.29298L9.29289 3.29298L9.36907 3.22462C9.76184 2.90427 10.3408 2.92686 10.707 3.29298L15.707 8.29298L15.7753 8.36915C16.0957 8.76192 16.0731 9.34092 15.707 9.70704C15.3408 10.0732 14.7618 10.0958 14.3691 9.7754L14.2929 9.70704L10.9999 6.41407V16C10.9999 16.5523 10.5522 17 9.99992 17C9.44764 17 8.99992 16.5523 8.99992 16Z" />
			</svg>
		</button>
	);
};

const StopButton = ({
	stop,
	stopping,
}: {
	stop: () => void;
	stopping: boolean;
}) => {
	const t = useTranslations("chat.composer");
	return (
	<button
		type="button"
		disabled={stopping}
		onClick={stop}
		aria-label={stopping ? t("stopping") : t("stop")}
		className="flex size-[38px] cursor-pointer items-center justify-center rounded-full border border-input bg-card text-subtle transition-colors hover:border-destructive/35 hover:bg-destructive/8 hover:text-destructive disabled:cursor-wait disabled:border-input disabled:bg-card disabled:text-subtle"
	>
		{stopping ? (
			<Loader2 className="size-[18px] animate-spin" />
		) : (
			<svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor">
				<rect x="5" y="5" width="10" height="10" rx="2" />
			</svg>
		)}
	</button>
	);
};

const ConnectButton = ({
	needsAttention,
	onClick,
}: {
	needsAttention: boolean;
	onClick: () => void;
}) => {
	const t = useTranslations("chat.composer.resourcesButton");
	return (
		<button
			type="button"
			onClick={onClick}
			aria-label={needsAttention ? t("reviewLabel") : t("viewLabel")}
			title={needsAttention ? t("reviewTitle") : t("viewTitle")}
			className={cn(
				composerPillClass,
				"flex shrink-0 cursor-pointer items-center justify-center whitespace-nowrap",
				needsAttention
					? "bg-primary text-primary-foreground shadow-submit hover:bg-primary hover:opacity-90 dark:bg-primary dark:hover:bg-primary"
					: "w-[34px] px-0 text-subtle dark:text-panel-body",
				mobileOptionRowClass,
				"max-md:order-5 max-md:text-foreground max-md:shadow-none",
			)}
		>
			<PlugIcon className="size-3.5" />
			<MobileOptionLabel>{t("label")}</MobileOptionLabel>
			{needsAttention && (
				<span className="max-md:ml-auto max-md:rounded-full max-md:bg-primary max-md:px-2.5 max-md:py-0.5 max-md:text-[12px] max-md:font-semibold max-md:text-primary-foreground">
					{t("connect")}
				</span>
			)}
		</button>
	);
};

export default ChatPromptInput;
