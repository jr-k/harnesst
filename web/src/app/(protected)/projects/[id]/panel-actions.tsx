import { Loader2 } from "lucide-react";

export const fieldClass =
	"w-full rounded-[9px] border border-input bg-card px-3 text-[13px] text-foreground outline-none transition-[border-color,box-shadow] placeholder:text-meta focus:border-brand focus:shadow-[0_0_0_3px_rgba(227,143,87,0.10)] disabled:cursor-not-allowed disabled:opacity-60";

export function PanelActions({
	dirty,
	saving,
	disabled,
	saveLabel = "Save",
	onDiscard,
	onSave,
}: {
	dirty: boolean;
	saving: boolean;
	disabled: boolean;
	saveLabel?: string;
	onDiscard: () => void;
	onSave: () => void;
}) {
	return (
		<div className="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
			<button
				type="button"
				disabled={!dirty || saving}
				onClick={onDiscard}
				className="cursor-pointer whitespace-nowrap rounded-[7px] border border-input bg-card px-3 py-1.5 text-[12px] font-semibold text-foreground transition-colors hover:border-border-hover disabled:cursor-not-allowed disabled:opacity-45"
			>
				Discard
			</button>
			<button
				type="button"
				disabled={disabled || !dirty || saving}
				onClick={onSave}
				className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] bg-foreground px-3 py-1.5 text-[12px] font-semibold text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
			>
				{saving && <Loader2 className="size-3.5 animate-spin" />}
				{saving ? "Saving…" : saveLabel}
			</button>
		</div>
	);
}
