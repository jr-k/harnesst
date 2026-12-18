"use client";

import { useEffect, useRef, useState } from "react";
import { FileX2, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { PanelActions } from "@/app/(protected)/projects/[id]/panel-actions";
import { Kbd } from "@/app/(protected)/settings/settings-ui";
import { CodeEditor } from "@/components/codebases/code-editor";
import { getApiErrorMessage } from "@/lib/api/errors";
import { readCodebaseFile, writeCodebaseFile } from "@/lib/api/resources/codebases";
import { cn } from "@/lib/utils";
import type { CodebaseFileContent } from "@/types/codebases";

function formatSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function FileView({
	codebaseId,
	threadId,
	path,
	refreshKey,
	canWrite = false,
	running = false,
	onDirtyChange,
	onSaved,
	className,
}: {
	codebaseId: string;
	threadId?: string | null;
	path: string;
	/** Changes when the file may have changed on disk. */
	refreshKey?: string | number;
	/** The viewer may save files in this working copy. */
	canWrite?: boolean;
	/** The agent is working: saving waits for it. */
	running?: boolean;
	onDirtyChange?: (dirty: boolean) => void;
	onSaved?: () => void;
	className?: string;
}) {
	const t = useTranslations("code.explorer");
	const [file, setFile] = useState<CodebaseFileContent>();
	const [error, setError] = useState<string>();
	const [draft, setDraft] = useState("");
	const [saving, setSaving] = useState(false);
	const dirty = file !== undefined && draft !== (file.content ?? "");
	const dirtyRef = useRef(dirty);
	dirtyRef.current = dirty;
	const editable = canWrite && file !== undefined && !file.binary && !file.truncated;

	useEffect(() => {
		onDirtyChange?.(dirty);
	}, [dirty, onDirtyChange]);

	useEffect(() => {
		let cancelled = false;
		readCodebaseFile(codebaseId, path, threadId)
			.then((next) => {
				// An agent may rewrite the file during a run: follow it, unless
				// the user is in the middle of an edit.
				if (cancelled || dirtyRef.current) return;
				setFile(next);
				setDraft(next.content ?? "");
				setError(undefined);
			})
			.catch((cause: unknown) => {
				if (!cancelled) setError(getApiErrorMessage(cause, t("readFailed")));
			});
		return () => {
			cancelled = true;
		};
	}, [codebaseId, threadId, path, refreshKey, t]);

	const save = async () => {
		if (!file || !dirty || saving || running || !editable) return;
		setSaving(true);
		try {
			const saved = await writeCodebaseFile(codebaseId, {
				path,
				content: draft,
				threadId,
				expectedRevision: file.revision,
			});
			setFile(saved);
			setDraft(saved.content ?? "");
			toast.success(t("saved"));
			onSaved?.();
		} catch (cause) {
			toast.error(getApiErrorMessage(cause, t("saveFailed")));
		} finally {
			setSaving(false);
		}
	};

	return (
		<div className={cn("flex min-h-0 min-w-0 flex-col", className)}>
			<div className="flex h-11 shrink-0 items-center gap-2 border-b border-hairline px-3">
				<span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-subtle" title={path}>
					{path}
				</span>
				{file && (
					<span className="shrink-0 font-mono text-[11px] text-meta">{formatSize(file.size)}</span>
				)}
			</div>
			{error && !file ? (
				<div className="flex flex-col items-center px-6 py-10 text-center">
					<FileX2 className="size-5 text-faint" />
					<p className="mt-2 text-[12.5px] text-meta">{error}</p>
				</div>
			) : !file ? (
				<div className="flex min-h-0 flex-1 items-center justify-center">
					<Loader2 className="size-4 animate-spin text-meta" />
				</div>
			) : file.binary ? (
				<p className="px-6 py-10 text-center text-[12.5px] text-meta">{t("binary")}</p>
			) : (
				<>
					{file.truncated && (
						<p className="border-b border-hairline bg-muted/40 px-3 py-1.5 text-[11.5px] text-meta">
							{t("truncated")}
						</p>
					)}
					<CodeEditor
						path={path}
						value={draft}
						editable={editable}
						onChange={setDraft}
						onSave={() => {
							void save();
						}}
					/>
					{editable && (
						<PanelActions
							dirty={dirty}
							saving={saving}
							disabled={running}
							hint={
								running ? (
									t("waitForAgent")
								) : (
									<span className="max-sm:hidden">
										{t.rich("saveHint", { key: (chunks) => <Kbd>{chunks}</Kbd> })}
									</span>
								)
							}
							onDiscard={() => {
								setDraft(file.content ?? "");
							}}
							onSave={() => {
								void save();
							}}
						/>
					)}
				</>
			)}
		</div>
	);
}
