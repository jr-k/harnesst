import { advanceWorkspaceGeneration } from "@/lib/workspace-generation";
import { useActiveRunsStore } from "@/stores/active-runs-store";
import { useAgentsStore } from "@/stores/agents-store";
import { useChatHeaderStore } from "@/stores/chat-header-store";
import { useCodebasesStore } from "@/stores/codebases-store";
import { useMcpServersStore } from "@/stores/mcp-servers-store";
import { useModelsStore } from "@/stores/models-store";
import { usePendingMessageStore } from "@/stores/pending-message-store";
import { useProjectsStore } from "@/stores/projects-store";
import { useSkillsStore } from "@/stores/skills-store";
import { useThreadTagsStore } from "@/stores/thread-tags-store";
import { useThreadTabsStore } from "@/stores/thread-tabs-store";
import { useThreadsStore } from "@/stores/threads-store";
import { useTriggerRunsStore } from "@/stores/trigger-runs-store";
import { useTriggersStore } from "@/stores/triggers-store";
import { useUsageSummariesStore } from "@/stores/usage-summaries-store";
import { useWorkspaceEventsStore } from "@/stores/workspace-events-store";

export function resetWorkspaceStores(): void {
	advanceWorkspaceGeneration();
	useAgentsStore.setState({ agents: [], isInitialized: false });
	useThreadsStore.setState({
		threads: [],
		tabThreads: [],
		goneThreadIds: [],
		total: 0,
		isInitialized: false,
		isLoadingMore: false,
	});
	useThreadTagsStore.setState({ tags: [], dialog: null });
	useProjectsStore.setState({
		projects: [],
		tree: [],
		archivedThreads: [],
		detailsById: {},
		detailLoadingById: {},
		detailAccessLostById: {},
		mountedDetailIds: {},
		isInitialized: false,
		isLoading: false,
	});
	useCodebasesStore.setState({ codebases: [], isInitialized: false });
	useMcpServersStore.setState({ mcpServers: [], isInitialized: false });
	useTriggersStore.setState({ triggers: [], isInitialized: false });
	useTriggerRunsStore.setState({ runsByTrigger: {} });
	useUsageSummariesStore.setState({ byDimension: {}, details: {} });
	useSkillsStore.setState({
		skills: [],
		isInitialized: false,
		sources: [],
		sourcesInitialized: false,
	});
	useModelsStore.setState({ models: [], isInitialized: false });
	useActiveRunsStore.setState((state) => ({
		confirmedThreadIds: [],
		optimisticMarkedAt: {},
		pollEpoch: state.pollEpoch + 1,
		lastPolledAt: null,
		pendingSince: null,
		pollSeq: state.pollSeq + 1,
	}));
	usePendingMessageStore.setState({
		pendingMessages: new Map(),
		optimisticMessages: new Map(),
	});
	useWorkspaceEventsStore.getState().reset();
	useThreadTabsStore.getState().reset();
	useChatHeaderStore.getState().clearCurrentChat();
}
