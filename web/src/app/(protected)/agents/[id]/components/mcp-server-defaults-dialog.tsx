"use client";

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
							{server.name} settings
						</DialogTitle>
						<DialogDescription className="text-[12px]">
							How this server starts in new conversations.
						</DialogDescription>
					</div>
				</DialogHeader>

				<div className="flex flex-col gap-4 px-6 py-5">
					<div className="flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3">
						<div className="min-w-0 flex-1">
							<p className="text-[13px] font-semibold text-foreground">
								Enabled in new conversations
							</p>
							<p className="mt-0.5 text-[11.5px] leading-[1.45] text-meta dark:text-panel-dim">
								{overridden
									? "Lazy mode enables it in every conversation."
									: "Users can still turn it on or off in each conversation."}
							</p>
						</div>
						<Switch
							checked={overridden || enabledByDefault}
							disabled={disabled || overridden}
							onCheckedChange={(checked) => {
								onEnabledByDefaultChange?.(checked);
							}}
							aria-label={`Enable ${server.name} by default in new conversations`}
						/>
					</div>

					<div className="flex flex-col gap-2 text-[12.5px] leading-[1.55] text-muted-foreground">
						<p>
							This agent&apos;s tool discovery uses resource selections (Eager
							or Precision): the model only sees the tools of the MCP servers
							enabled in the conversation. Turning this off keeps{" "}
							{server.name} out of new conversations until someone enables it.
						</p>
						<p>
							In Lazy mode, every server is enabled and a router picks the
							relevant ones for each message, so this setting has no effect.
							The same goes for a conversation switched to Lazy or Force all.
						</p>
					</div>
				</div>

				<DialogFooter className="border-t border-hover px-6 py-4 dark:border-white/5">
					<DialogButton
						onClick={() => {
							onOpenChange(false);
						}}
					>
						Done
					</DialogButton>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
