"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { ChevronDown, Info, Loader2, TriangleAlert } from "lucide-react";
import ConfirmDialog from "@/components/ui/confirm-dialog";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { getApiErrorMessage } from "@/lib/api/errors";
import * as langfuseApi from "@/lib/api/resources/langfuse";
import { cn } from "@/lib/utils";
import { relativeTime } from "../../skills/lib/relative-time";
import LangfusePublishDialog from "./langfuse-publish-dialog";

type PromptVersion = langfuseApi.LangfusePromptVersion;

interface AgentLangfusePanelProps {
	agentId: string;
	agentName: string;
	readOnly: boolean;
	isWorkspaceAdmin: boolean;
	pickedVersion: number | null;
	hasUnsavedEdits: boolean;
	onPick: (version: PromptVersion) => void;
}

function LabelPill({ label }: { label: string }) {
	return (
		<span
			className={cn(
				"rounded-full px-1.5 py-px text-[11px] font-semibold",
				label === "production"
					? "bg-foreground text-background"
					: "bg-hover text-foreground dark:bg-white/10 dark:text-panel-body",
			)}
		>
			{label}
		</span>
	);
}

function VersionMeta({ version }: { version: PromptVersion }) {
	const details = [
		version.author,
		version.createdAt ? relativeTime(version.createdAt) : null,
	].filter(Boolean);
	return (
		<span className="flex flex-wrap items-center gap-1.5 text-[11.5px] font-normal text-meta dark:text-panel-dim">
			{version.labels.map((label) => (
				<LabelPill key={label} label={label} />
			))}
			{details.join(" / ")}
		</span>
	);
}

function LangfuseLogo() {
	return (
		<Image
			unoptimized
			src="https://pub-7a6e8912b3c448b8a8bfa47a0363f7bc.r2.dev/assets/icons/langfuse.png"
			alt=""
			width={14}
			height={14}
			className="size-3.5 object-contain"
		/>
	);
}

function Spinner() {
	return (
		<div className="flex items-center gap-2 py-6 text-[13px] text-meta dark:text-panel-dim">
			<Loader2 className="size-4 animate-spin" />
			Loading versions…
		</div>
	);
}

export default function AgentLangfusePanel({
	agentId,
	agentName,
	readOnly,
	isWorkspaceAdmin,
	pickedVersion,
	hasUnsavedEdits,
	onPick,
}: AgentLangfusePanelProps) {
	const [prompt, setPrompt] = useState<langfuseApi.LangfusePrompt | null>(null);
	const [versions, setVersions] = useState<PromptVersion[] | null>(null);
	const [publishOpen, setPublishOpen] = useState(false);
	const [publishNotice, setPublishNotice] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState<PromptVersion | null>(null);
	const loadRequest = useRef(0);

	const refresh = useCallback(() => {
		const request = ++loadRequest.current;
		const onError = (err: unknown) => {
			if (loadRequest.current === request) {
				setError(getApiErrorMessage(err, "Failed to reach Langfuse"));
			}
		};
		if (readOnly) {
			void langfuseApi.getLangfusePrompt(agentId).then((value) => {
				if (loadRequest.current === request) {
					setPrompt(value);
					setError(null);
				}
			}, onError);
		} else {
			void langfuseApi.listLangfuseVersions(agentId).then((value) => {
				if (loadRequest.current === request) {
					setVersions(value);
					setError(null);
				}
			}, onError);
		}
	}, [agentId, readOnly]);

	useEffect(() => {
		refresh();
		return () => {
			loadRequest.current += 1;
		};
	}, [refresh]);

	const errorBox = error && (
		<div className="rounded-md bg-destructive/10 px-4 py-2.5 text-[13px] text-destructive">
			{error}
		</div>
	);

	const noticeBox = publishNotice && (
		<div className="rounded-md bg-hover px-4 py-2.5 text-[13px] text-foreground dark:bg-white/10 dark:text-panel-body">
			{publishNotice}
		</div>
	);

	const publishForm = (placeholder: string) =>
		isWorkspaceAdmin ? (
			<>
				<button
					type="button"
					onClick={() => {
						setPublishNotice(null);
						setPublishOpen(true);
					}}
					className="shrink-0 cursor-pointer self-start whitespace-nowrap rounded-[7px] bg-foreground px-4 py-2 text-[13px] font-semibold text-background transition-opacity hover:opacity-90"
				>
					Publish to Langfuse
				</button>
				<LangfusePublishDialog
					agentId={agentId}
					open={publishOpen}
					onOpenChange={setPublishOpen}
					messagePlaceholder={placeholder}
					onPublished={(version, label) => {
						if (label === "production") {
							setPublishNotice(null);
						} else {
							setPublishNotice(
								`Published v${version.version} with the ${label} label. The production version shown here is unchanged.`,
							);
						}
						refresh();
					}}
				/>
			</>
		) : (
			<p className="text-[12.5px] text-meta dark:text-panel-dim">
				Only workspace admins can publish to Langfuse.
			</p>
		);

	if (!readOnly) {
		if (!versions) return errorBox || <Spinner />;
		const current =
			versions.find((version) => version.version === pickedVersion) ??
			versions.find((version) => version.labels.includes("production"));
		const pick = (version: PromptVersion) => {
			if (version.version === current?.version && !hasUnsavedEdits) return;
			if (hasUnsavedEdits) setPending(version);
			else onPick(version);
		};
		return (
			<div className="flex flex-col gap-2">
				{errorBox}
				{versions.length === 0 ? (
					<p className="text-[13px] text-meta dark:text-panel-dim">
						No Langfuse versions yet. Save the agent, then publish its
						instructions from this tab.
					</p>
				) : (
					<>
						<span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-foreground">
							<LangfuseLogo />
							Langfuse version
						</span>
						<DropdownMenu
							align="start"
							className="w-[var(--radix-dropdown-menu-trigger-width)]"
							trigger={
								<button
									type="button"
									className="flex w-full cursor-pointer items-center gap-2.5 rounded-[10px] border border-input bg-card px-3 py-2.5 text-left text-[13px] transition-colors hover:border-border-hover data-[state=open]:border-brand data-[state=open]:shadow-[0_0_0_3px_rgba(227,143,87,0.10)]"
								>
									{current ? (
										<>
											<span className="font-mono font-semibold text-foreground">
												v{current.version}
											</span>
											{current.labels
												.filter((label) => label === "production")
												.map((label) => (
													<LabelPill key={label} label={label} />
												))}
											<span className="min-w-0 flex-1 truncate text-muted-foreground">
												{current.commitMessage}
											</span>
										</>
									) : (
										<span className="flex-1 text-muted-foreground">
											Select a version
										</span>
									)}
									<ChevronDown className="size-3.5 shrink-0 text-meta" />
								</button>
							}
							items={versions.map((version) => ({
								active: version.version === current?.version,
								onClick: () => {
									pick(version);
								},
								label: (
									<span className="flex items-start gap-2.5">
										<span className="w-7 shrink-0 font-mono font-semibold">
											v{version.version}
										</span>
										<span className="flex min-w-0 flex-col gap-1">
											<span className="font-semibold">
												{version.commitMessage || "No commit message"}
											</span>
											<VersionMeta version={version} />
										</span>
									</span>
								),
							}))}
						/>
						{pickedVersion !== null && (
							<div className="mt-1 flex items-start gap-2.5 rounded-[10px] bg-hover px-4 py-3 text-[13px] text-foreground dark:bg-white/5">
								<Info className="mt-0.5 size-4 shrink-0 text-brand" />
								<span>
									{isWorkspaceAdmin ? (
										<>
											When you save, <strong>v{pickedVersion}</strong>{" "}
											becomes the production version in Langfuse.
										</>
									) : (
										<>
											When you save, <strong>v{pickedVersion}</strong>{" "}
											becomes this agent&apos;s instructions. Langfuse production
											stays unchanged.
										</>
									)}
								</span>
							</div>
						)}
					</>
				)}
				<ConfirmDialog
					open={pending !== null}
					onOpenChange={(open) => {
						if (!open) setPending(null);
					}}
					title="Replace your unsaved edits?"
					description={`Loading v${pending?.version ?? ""} will replace the current instructions. Your unsaved changes will be lost.`}
					confirmLabel="Replace"
					onConfirm={() => {
						if (pending) onPick(pending);
					}}
				/>
			</div>
		);
	}

	if (!prompt) return errorBox || <Spinner />;

	if (!prompt.production) {
		return (
			<div className="flex flex-col gap-3 rounded-[10px] border border-dashed border-input px-5 py-6">
				{errorBox}
				{noticeBox}
				<p className="flex items-center gap-2 text-[14px] font-semibold text-foreground">
					<LangfuseLogo />
					Manage agent instructions with Langfuse
				</p>
				<p className="text-[13px] text-muted-foreground">
					Publish the saved instructions as a production prompt. Langfuse
					keeps the version history for external consumers.
				</p>
				{publishForm(`Publish first version of ${agentName}`)}
			</div>
		);
	}

	const { production } = prompt;
	return (
		<div className="flex flex-col gap-3">
			{errorBox}
			{noticeBox}
			{prompt.diverged && (
				<div className="flex items-start gap-2.5 rounded-[10px] bg-warning-bg px-4 py-3 text-[13px] font-medium text-warning dark:bg-amber-950/30 dark:text-amber-400">
					<TriangleAlert className="mt-0.5 size-4 shrink-0" />
					The Langfuse production prompt and the agent instructions have
					diverged.
				</div>
			)}
			<div className="flex gap-2.5 rounded-[10px] border border-border bg-card px-4 py-3 text-[13px]">
				<span className="w-7 shrink-0 font-mono font-semibold text-foreground">
					v{production.version}
				</span>
				<span className="flex min-w-0 flex-col gap-1">
					<span className="font-semibold text-foreground">
						{production.commitMessage || "No commit message"}
					</span>
					<VersionMeta version={production} />
				</span>
			</div>
			{publishForm("Commit message (optional)")}
		</div>
	);
}
