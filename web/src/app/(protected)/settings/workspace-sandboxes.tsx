"use client";

import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useConfirmDialog } from "@/components/providers/dialog-provider";
import ResourceInUseDialog from "@/components/resource-in-use-dialog";
import { SandboxIcon } from "@/components/sandbox-icon";
import { SANDBOX_PROVIDER_LABELS } from "@/lib/sandbox-providers";
import * as sandboxesApi from "@/lib/api/resources/sandboxes";
import { useAgentsStore } from "@/stores/agents-store";
import type { BoundAgent } from "@/types/agents";
import type { Sandbox } from "@/types/sandboxes";
import SandboxDialog from "./sandbox-dialog";
import {
	SettingsGroup,
	SettingsSection,
	settingsButtonClass,
	settingsPrimaryButtonClass,
} from "./settings-ui";

interface WorkspaceSandboxesProps {
	onForbidden: () => void;
	/** Reports the registry size so the settings rail can show a count. */
	onCountChange?: (count: number) => void;
}

const isForbidden = (error: unknown): boolean =>
	error instanceof Object && "status" in error && error.status === 403;

export default function WorkspaceSandboxes({
	onForbidden,
	onCountChange,
}: WorkspaceSandboxesProps) {
	const confirmDialog = useConfirmDialog();
	const [sandboxes, setSandboxes] = useState<Sandbox[]>([]);
	const [isLoading, setIsLoading] = useState(true);
	const [loadFailed, setLoadFailed] = useState(false);
	const [status, setStatus] = useState<{
		kind: "info" | "error";
		text: string;
	} | null>(null);
	const [dialogOpen, setDialogOpen] = useState(false);
	const [editing, setEditing] = useState<Sandbox | null>(null);
	const [deleteTarget, setDeleteTarget] = useState<{
		sandbox: Sandbox;
		agents: BoundAgent[];
	} | null>(null);
	const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(new Set());

	const [hasLoaded, setHasLoaded] = useState(false);

	const loadSandboxes = useCallback(async () => {
		setIsLoading(true);
		setLoadFailed(false);
		try {
			setSandboxes(await sandboxesApi.listSandboxes());
			setHasLoaded(true);
		} catch (error: unknown) {
			if (isForbidden(error)) {
				onForbidden();
			}
			setLoadFailed(true);
		} finally {
			setIsLoading(false);
		}
	}, [onForbidden]);

	useEffect(() => {
		const timeoutId = window.setTimeout(() => {
			void loadSandboxes();
		}, 0);
		return () => {
			window.clearTimeout(timeoutId);
		};
	}, [loadSandboxes]);

	// Report the rail count after commit — never from inside a state updater,
	// which React may re-invoke — and only once real data has loaded.
	useEffect(() => {
		if (hasLoaded) onCountChange?.(sandboxes.length);
	}, [hasLoaded, onCountChange, sandboxes]);

	const setPending = (id: string, pending: boolean) => {
		setPendingIds((prev) => {
			const next = new Set(prev);
			if (pending) {
				next.add(id);
			} else {
				next.delete(id);
			}
			return next;
		});
	};

	const handleDelete = async (sandbox: Sandbox) => {
		setPending(sandbox.id, true);
		try {
			// A sandbox still enabled on agents can't be removed silently —
			// the dialog lists them and asks for an explicit detach + delete.
			const agents = await sandboxesApi.listSandboxAgents(sandbox.id);
			if (agents.length > 0) {
				setDeleteTarget({ sandbox, agents });
				return;
			}
			if (
				!(await confirmDialog({
					title: `Delete “${sandbox.name}”?`,
					description:
						"This sandbox configuration will be removed from the workspace permanently.",
					confirmLabel: "Delete sandbox",
					destructive: true,
				}))
			)
				return;
			await sandboxesApi.deleteSandbox(sandbox.id);
			useAgentsStore.getState().removeSandboxBinding(sandbox.id);
			setSandboxes((prev) => prev.filter((s) => s.id !== sandbox.id));
		} catch (error: unknown) {
			if (isForbidden(error)) {
				onForbidden();
			} else {
				setStatus({ kind: "error", text: "Could not delete the sandbox." });
			}
		} finally {
			setPending(sandbox.id, false);
		}
	};

	const handleDetachAndDelete = async () => {
		if (!deleteTarget) return;
		const { sandbox } = deleteTarget;
		try {
			await sandboxesApi.deleteSandbox(sandbox.id, { detachAgents: true });
		} catch (error: unknown) {
			if (isForbidden(error)) {
				onForbidden();
				return;
			}
			throw error; // the dialog shows its own banner
		}
		useAgentsStore.getState().removeSandboxBinding(sandbox.id);
		setSandboxes((prev) => prev.filter((s) => s.id !== sandbox.id));
	};

	const handleSaved = (saved: Sandbox) => {
		setStatus(null);
		setSandboxes((prev) =>
			prev.some((s) => s.id === saved.id)
				? prev.map((s) => (s.id === saved.id ? saved : s))
				: [...prev, saved],
		);
	};

	return (
		<>
			<SandboxDialog
				open={dialogOpen}
				onOpenChange={setDialogOpen}
				sandbox={editing}
				onSaved={handleSaved}
			/>
			<ResourceInUseDialog
				open={deleteTarget !== null}
				onOpenChange={(open) => {
					if (!open) setDeleteTarget(null);
				}}
				resourceLabel="Sandbox"
				resourceName={deleteTarget?.sandbox.name ?? null}
				agents={deleteTarget?.agents ?? []}
				consequence="code execution"
				onConfirm={handleDetachAndDelete}
			/>

			<SettingsSection
				title="Execution backends"
				description="Register OpenSandbox VMs, Cloud Run gateways or Daytona workspaces, then attach one to an agent so it can run code."
				actions={
					<button
						type="button"
						onClick={() => {
							setEditing(null);
							setDialogOpen(true);
						}}
						className={settingsPrimaryButtonClass}
					>
						<Plus />
						Add sandbox
					</button>
				}
				bare
			>
				{status && (
					<p
						className={`mb-3 text-[12.5px] font-medium ${
							status.kind === "error"
								? "text-destructive"
								: "text-subtle dark:text-panel-body"
						}`}
					>
						{status.text}
					</p>
				)}
				<SettingsGroup>
					{isLoading ? (
						<div className="px-4 py-12 text-center text-[13px] font-medium text-meta dark:text-panel-dim">
							Loading…
						</div>
					) : loadFailed ? (
						<div className="px-4 py-12 text-center">
							<p className="mb-3 text-[13px] font-medium text-meta dark:text-panel-dim">
								Could not load sandboxes.
							</p>
							<button
								type="button"
								className={settingsButtonClass}
								onClick={() => {
									void loadSandboxes();
								}}
							>
								Retry
							</button>
						</div>
					) : sandboxes.length === 0 ? (
						<div className="px-4 py-12 text-center text-[13px] font-medium text-meta dark:text-panel-dim">
							No sandboxes yet. Add one to give agents code execution.
						</div>
					) : (
						sandboxes.map((sandbox) => (
							<div key={sandbox.id} className="flex items-center gap-3 px-4 py-3">
								<span className="flex size-8 shrink-0 items-center justify-center rounded-[8px] border border-border bg-background dark:border-white/10 dark:bg-white/[0.04]">
									<SandboxIcon
										sandboxId={sandbox.id}
										imageRevision={sandbox.imageRevision}
										provider={sandbox.provider}
										size={16}
									/>
								</span>
								<div className="min-w-0 flex-1">
									<p className="truncate text-[13.5px] font-medium text-foreground">
										{sandbox.name}
									</p>
									<p className="mt-0.5 truncate text-[12px] text-subtle dark:text-panel-body">
										{SANDBOX_PROVIDER_LABELS[sandbox.provider]}
										<span className="text-meta dark:text-panel-dim">
											{" / "}
											<span className="font-mono text-[11.5px]">{sandbox.url}</span>
										</span>
									</p>
								</div>
								<button
									type="button"
									title="Edit sandbox"
									aria-label={`Edit ${sandbox.name}`}
									onClick={() => {
										setEditing(sandbox);
										setDialogOpen(true);
									}}
									className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px] text-meta transition-colors hover:bg-hover hover:text-foreground dark:hover:bg-white/10"
								>
									<Pencil className="size-3.5" />
								</button>
								<button
									type="button"
									title="Delete sandbox"
									aria-label={`Delete ${sandbox.name}`}
									disabled={pendingIds.size > 0 || deleteTarget !== null}
									onClick={() => {
										void handleDelete(sandbox);
									}}
									className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px] text-meta transition-colors hover:bg-destructive/10 hover:text-destructive disabled:cursor-default disabled:opacity-50"
								>
									<Trash2 className="size-3.5" />
								</button>
							</div>
						))
					)}
				</SettingsGroup>
			</SettingsSection>
		</>
	);
}
