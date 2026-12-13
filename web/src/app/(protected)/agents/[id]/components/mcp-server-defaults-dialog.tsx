"use client";

import { useTranslations } from "next-intl";
import { MCPServer } from "@/types/mcp-servers";
import { ServerIconTile } from "@/app/(protected)/mcp-servers/components/server-icon-tile";
import {
	Dialog,
	DialogButton,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";

interface MCPServerDefaultsDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	server: MCPServer;
	enabledByDefault: boolean;
	disabled?: boolean;
	/** The agent is in Lazy mode, which enables every server: shown on and locked. */
	overridden?: boolean;
	onEnabledByDefaultChange?: (enabled: boolean) => void;
}

/**
 * Whether new conversations start with the server enabled. It only has an
 * effect with per-conversation resource selections (Eager, Precision): Lazy
 * and Force all enable every server.
 */
export default function MCPServerDefaultsDialog({
	open,
	onOpenChange,
	server,
	enabledByDefault,
	disabled,
	overridden = false,
	onEnabledByDefaultChange,
}: MCPServerDefaultsDialogProps) {
	const t = useTranslations("agents.serverDefaults");
	const tc = useTranslations("common");
	const tShared = useTranslations("agents.common");
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="gap-0 p-0 sm:max-w-[480px]">
				<DialogHeader className="flex-row items-center gap-3 border-b border-hover px-6 py-5 dark:border-white/5">
					<ServerIconTile
						iconUrl={server.iconUrl}
						serverId={server.id}
						imageRevision={server.imageRevision}
						name={server.name}
						size={38}
					/>
					<div className="flex min-w-0 flex-col gap-0.5">
						<DialogTitle className="text-[18px]">
							{t("title", { name: server.name })}
						</DialogTitle>
						<DialogDescription className="text-[12px]">
							{t("description")}
						</DialogDescription>
					</div>
				</DialogHeader>

				<div className="flex flex-col gap-4 px-6 py-5">
					<div className="flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3">
						<div className="min-w-0 flex-1">
							<p className="text-[13px] font-semibold text-foreground">
								{t("enabledInNew")}
							</p>
							<p className="mt-0.5 text-[11.5px] leading-[1.45] text-meta dark:text-panel-dim">
								{overridden ? t("lazyOverride") : t("perConversation")}
							</p>
						</div>
						<Switch
							checked={overridden || enabledByDefault}
							disabled={disabled || overridden}
							onCheckedChange={(checked) => {
								onEnabledByDefaultChange?.(checked);
							}}
							aria-label={tShared("enableByDefaultAria", { name: server.name })}
						/>
					</div>

					<div className="flex flex-col gap-2 text-[12.5px] leading-[1.55] text-muted-foreground">
						<p>{t("explanation", { name: server.name })}</p>
						<p>{t("lazyExplanation")}</p>
					</div>
				</div>

				<DialogFooter className="border-t border-hover px-6 py-4 dark:border-white/5">
					<DialogButton
						onClick={() => {
							onOpenChange(false);
						}}
					>
						{tc("done")}
					</DialogButton>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
