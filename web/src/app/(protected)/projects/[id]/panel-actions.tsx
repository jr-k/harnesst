import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

export const fieldClass =
	"w-full rounded-[9px] border border-input bg-card px-3 text-[13px] text-foreground outline-none transition-[border-color,box-shadow] placeholder:text-meta focus:border-brand focus:shadow-[0_0_0_3px_rgba(227,143,87,0.10)] disabled:cursor-not-allowed disabled:opacity-60";

/** Borderless editor surface for a field that sits inside an editor card. */
export const editorFieldClass =
	"w-full resize-none border-0 bg-transparent px-4 py-3 font-mono text-[12px] leading-5 text-foreground outline-none placeholder:text-meta";

/** Rounded card holding an editor, with its actions as the last row. */
export const editorCardClass =
	"flex min-h-0 flex-1 flex-col overflow-clip rounded-[12px] border border-border bg-card dark:border-white/[0.07] dark:bg-white/[0.025]";

export function PanelActions({
	dirty,
	saving,
	disabled,
	saveLabel,
	hint,
	className,
	onDiscard,
	onSave,
}: {
	dirty: boolean;
	saving: boolean;
	disabled: boolean;
	saveLabel?: string;
	/** Shown on the left, e.g. the save shortcut or a size. */
	hint?: React.ReactNode;
	className?: string;
	onDiscard: () => void;
	onSave: () => void;
}) {
	const t = useTranslations("projects.panelActions");
	const tc = useTranslations("common");
	return (
		<div
			className={cn(
				"flex shrink-0 items-center gap-2 border-t border-hairline px-3 py-2.5 dark:border-white/[0.06]",
				className,
			)}
		>
			<span className="min-w-0 flex-1 truncate text-[11.5px] text-meta dark:text-panel-dim">
				{dirty ? t("unsavedChanges") : hint}
			</span>
			<button
				type="button"
				disabled={!dirty || saving}
				onClick={onDiscard}
				className="inline-flex h-8 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-[8px] border border-input bg-card px-3 text-[12.5px] font-medium text-foreground shadow-raised transition-colors hover:border-border-hover hover:bg-hover disabled:cursor-not-allowed disabled:opacity-45 dark:border-white/10 dark:bg-white/[0.05] dark:hover:bg-white/[0.08]"
			>
				{t("discard")}
			</button>
			<button
				type="button"
				disabled={disabled || !dirty || saving}
				onClick={onSave}
				className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[8px] bg-foreground px-3.5 text-[12.5px] font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
			>
				{saving && <Loader2 className="size-3.5 animate-spin" />}
				{saving ? tc("saving") : (saveLabel ?? tc("save"))}
			</button>
		</div>
	);
}
