import type { ResourceVisibility } from "./visibility";

export type CodebaseSource = "git" | "local";

export interface Codebase {
	id: string;
	ownerId: string;
	ownerName: string | null;
	name: string;
	description: string;
	emoji: string | null;
	color: string | null;
	/** Set while the codebase has an uploaded image; it wins over emoji and color. */
	imageRevision: string | null;
	/** Slash-delimited, e.g. "Clients/Acme". */
	group: string | null;
	instructions: string;
	visibility: ResourceVisibility;
	teamIds: string[];
	source: CodebaseSource;
	gitUrl: string | null;
	gitRef: string | null;
	hasGitToken: boolean;
	localPath: string | null;
	sandboxId: string | null;
	/** Null: detected from the repository's files. */
	buildConfig: CodebaseBuildConfig | null;
	/** The caller's own conversations in this codebase. */
	threadCount: number;
	canEdit: boolean;
	isFavorite: boolean;
	createdAt: string;
	updatedAt: string;
}

export interface CodebaseCreate {
	name: string;
	description?: string;
	emoji?: string | null;
	color?: string | null;
	group?: string | null;
	instructions?: string;
	visibility: ResourceVisibility;
	teamIds: string[];
	source: CodebaseSource;
	gitUrl?: string | null;
	gitRef?: string | null;
	gitToken?: string | null;
	localPath?: string | null;
	sandboxId?: string | null;
}

export interface CodebasePatch {
	name?: string;
	description?: string;
	emoji?: string | null;
	color?: string | null;
	group?: string | null;
	instructions?: string;
	visibility?: ResourceVisibility;
	teamIds?: string[];
	gitRef?: string | null;
	/** An empty string clears the stored token. */
	gitToken?: string;
	sandboxId?: string | null;
	/** Null goes back to the detected configuration. */
	buildConfig?: CodebaseBuildConfig | null;
}

export interface CodebaseFileList {
	/** False when there is no working copy to read yet. */
	available: boolean;
	files: string[];
	truncated: boolean;
	branch: string | null;
	reason: string | null;
}

export interface CodebaseFileContent {
	path: string;
	content: string | null;
	binary: boolean;
	truncated: boolean;
	size: number;
	revision: string;
}

export interface CodebaseCheckpoint {
	id: string;
	label: string;
	createdAt: string;
}

export interface CodebaseChangedFile {
	path: string;
	status: "added" | "modified" | "deleted" | "renamed";
	additions: number;
	deletions: number;
	previousPath: string | null;
}

/** The changes from one checkpoint to the next (or to now): usually one
 *  agent turn's. */
export interface CodebaseChangeBatch {
	checkpoint: CodebaseCheckpoint;
	kind: "turn" | "restore" | "manual";
	/** The message that started the turn, when the run is still on record. */
	prompt: string | null;
	/** Null for changes up to now. */
	endedAt: string | null;
	files: CodebaseChangedFile[];
	diff: string;
	truncated: boolean;
}

export interface CodebaseChanges {
	available: boolean;
	baseline: CodebaseCheckpoint | null;
	files: CodebaseChangedFile[];
	diff: string;
	truncated: boolean;
	/** Newest first. */
	checkpoints: CodebaseCheckpoint[];
	/** Newest first, without the empty ones. */
	batches: CodebaseChangeBatch[];
}

export type PullRequestState = "open" | "draft" | "merged" | "closed" | "unknown";

export interface CodebasePullRequest {
	url: string;
	forge: "github" | "gitlab";
	repository: string;
	number: number;
	/** Null when the forge could not be read (private repository, rate limit). */
	title: string | null;
	state: PullRequestState;
	sourceBranch: string | null;
	targetBranch: string | null;
	author: string | null;
	createdAt: string | null;
	updatedAt: string | null;
	additions: number | null;
	deletions: number | null;
	changedFiles: number | null;
}

export interface CodebasePullRequests {
	items: CodebasePullRequest[];
}

/** Commands run in the working copy's root. The preview serves on `$PORT`. */
export type BuildRuntime = "commands" | "dockerfile" | "compose";

export interface CodebaseBuildConfig {
	runtime: BuildRuntime;
	buildCommand: string | null;
	previewCommand: string | null;
	previewPort: number | null;
	outputDir: string | null;
	dockerfile: string | null;
	dockerContext: string | null;
	composeFile: string | null;
	composeService: string | null;
	containerPort: number | null;
}

/** What the repository suggests for each runtime. */
export interface CodebaseBuildSuggestions {
	commands: CodebaseBuildConfig;
	dockerfile: CodebaseBuildConfig | null;
	compose: CodebaseBuildConfig | null;
	composeServices: string[];
}

export interface CodebaseDockerStatus {
	available: boolean;
	version: string | null;
	problem: "sandbox_disabled" | "not_running" | null;
	detail: string | null;
}

export interface CodebaseDockerImage {
	name: string;
	size: number | null;
	createdAt: string | null;
}

export interface CodebaseComposeService {
	name: string;
	/** Docker's words: "running", "exited"... */
	state: string;
	status: string;
	previewed: boolean;
}

export type BuildStatus = "idle" | "running" | "succeeded" | "failed" | "stopped";
export type PreviewStatus = "stopped" | "starting" | "running" | "failed";

export interface CodebaseBuildRun {
	status: BuildStatus;
	command: string | null;
	startedAt: string | null;
	exitCode: number | null;
	log: string;
}

export interface CodebasePreview {
	status: PreviewStatus;
	command: string | null;
	startedAt: string | null;
	/** Reached at `p--{token}.<host>`, or `/codebases/previews/{token}/`. */
	token: string | null;
	log: string;
}

export interface CodebaseBuildState {
	/** False when there is no working copy to build yet. */
	available: boolean;
	reason: string | null;
	config: CodebaseBuildConfig;
	/** The configuration comes from the repository's files. */
	detected: boolean;
	framework: string | null;
	build: CodebaseBuildRun;
	preview: CodebasePreview;
	output: { path: string; exists: boolean } | null;
	/** Only for the Docker runtimes. */
	docker: CodebaseDockerStatus | null;
	image: CodebaseDockerImage | null;
	services: CodebaseComposeService[];
}

export interface CodebaseReleaseAsset {
	id: string;
	name: string;
	size: number | null;
	downloadCount: number | null;
	url: string;
	/** Downloaded through the backend, which holds the codebase's token. */
	proxied: boolean;
}

export interface CodebaseRelease {
	name: string;
	tag: string;
	url: string;
	publishedAt: string | null;
	draft: boolean;
	prerelease: boolean;
	author: string | null;
	assets: CodebaseReleaseAsset[];
}

export interface CodebaseReleases {
	/** False for a codebase with no GitHub or GitLab remote. */
	available: boolean;
	forge: "github" | "gitlab" | null;
	repository: string | null;
	items: CodebaseRelease[];
	error: string | null;
}
