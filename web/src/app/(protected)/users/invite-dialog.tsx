"use client";

import { useEffect, useMemo, useState } from "react";
import { Copy, Check } from "lucide-react";
import { useTranslations } from "next-intl";
import {
	Dialog,
	DialogButton,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import * as invitesApi from "@/lib/api/resources/invites";
import * as teamsApi from "@/lib/api/resources/teams";
import { getApiErrorMessage } from "@/lib/api/errors";
import { useWorkspacesStore } from "@/stores/workspaces-store";
import type { Invite, Team, WorkspaceRole as Role } from "@/types/users";

const fieldClass =
	"w-full rounded-lg border border-input bg-card px-3 py-[9px] text-[13.5px] font-medium text-foreground outline-none transition-[border-color,box-shadow] placeholder:text-meta dark:placeholder:text-panel-dim focus:border-brand focus:shadow-[0_0_0_3px_rgba(227,143,87,0.10)]";
const labelClass = "text-[13px] font-semibold text-ink dark:text-panel-button";
const ROLES: Role[] = ["member", "editor", "admin"];

interface InviteDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onInviteCreated?: (invite: Invite) => void;
}

export default function InviteDialog({
	open,
	onOpenChange,
	onInviteCreated,
}: InviteDialogProps) {
	const t = useTranslations("users.inviteDialog");
	const tu = useTranslations("users");
	const tc = useTranslations("common");
	const workspaces = useWorkspacesStore((state) => state.workspaces);
	const activeWorkspaceId = useWorkspacesStore((state) => state.activeWorkspaceId);
	const adminWorkspaces = useMemo(
		() => workspaces.filter((workspace) => workspace.role === "admin"),
		[workspaces],
	);
	const [email, setEmail] = useState("");
	const [role, setRole] = useState<Role>("member");
	const [teamId, setTeamId] = useState("");
	const [isLoading, setIsLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [inviteUrl, setInviteUrl] = useState<string | null>(null);
	const [copied, setCopied] = useState(false);
	const [workspaceId, setWorkspaceId] = useState("");
	const [teams, setTeams] = useState<Team[]>([]);
	const selectedWorkspaceId =
		workspaceId ||
		(adminWorkspaces.some((workspace) => workspace.id === activeWorkspaceId)
			? (activeWorkspaceId ?? "")
			: (adminWorkspaces[0]?.id ?? ""));

	useEffect(() => {
		if (!open || !selectedWorkspaceId) return;
		let current = true;
		void teamsApi.listTeams(selectedWorkspaceId)
			.then((next) => { if (current) setTeams(next); })
			.catch(() => { if (current) setTeams([]); });
		return () => { current = false; };
	}, [open, selectedWorkspaceId]);

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		setError(null);
		setIsLoading(true);

		try {
			const invite = await invitesApi.createInvite({
				email,
				role,
				teamId: teamId || null,
				workspaceId: selectedWorkspaceId,
			});
			setInviteUrl(invite.inviteUrl);
			onInviteCreated?.(invite);
		} catch (err: unknown) {
			setError(getApiErrorMessage(err, tc("somethingWentWrong")));
		} finally {
			setIsLoading(false);
		}
	};

	const handleCopy = async () => {
		if (!inviteUrl) return;
		await navigator.clipboard.writeText(inviteUrl);
		setCopied(true);
		setTimeout(() => { setCopied(false); }, 2000);
	};

	const handleClose = () => {
		setEmail("");
		setRole("member");
		setTeamId("");
		setWorkspaceId("");
		setError(null);
		setInviteUrl(null);
		setCopied(false);
		onOpenChange(false);
	};

	return (
		<Dialog
			open={open}
			onOpenChange={(nextOpen) => {
				if (nextOpen) onOpenChange(true);
				else handleClose();
			}}
		>
			<DialogContent className="sm:max-w-[440px]">
				<DialogHeader>
					<DialogTitle>{t("title")}</DialogTitle>
					<DialogDescription>{t("description")}</DialogDescription>
				</DialogHeader>

				{inviteUrl ? (
					<div className="flex flex-col gap-5">
						<p className="text-[13px] leading-5 text-label dark:text-panel-body">
							{t.rich("shareLink", {
								email,
								strong: (chunks) => (
									<span className="font-semibold text-foreground">{chunks}</span>
								),
							})}
						</p>
						<div className="flex items-center gap-2">
							<input
								aria-label={t("inviteLink")}
								readOnly
								value={inviteUrl}
								className={`${fieldClass} min-w-0 flex-1 truncate font-mono text-[12px]`}
							/>
							<DialogButton
								variant="outline"
								onClick={() => { void handleCopy(); }}
								className={copied ? "text-success dark:text-panel-success" : undefined}
							>
								{copied ? (
									<Check className="size-3.5" />
								) : (
									<Copy className="size-3.5" />
								)}
								{copied ? t("copied") : tc("copy")}
							</DialogButton>
						</div>
						<DialogFooter>
							<DialogButton onClick={handleClose}>{tc("done")}</DialogButton>
						</DialogFooter>
					</div>
				) : (
					<form
						onSubmit={(e) => { void handleSubmit(e); }}
						className="flex flex-col gap-5"
					>
						{error && (
							<div className="rounded-[10px] bg-[#FBEFED] px-3.5 py-2.5 text-[13px] font-medium text-[#B04A3A] dark:bg-[#B04A3A]/10">
								{error}
							</div>
						)}

						{/* Email */}
						<div className="flex flex-col gap-[7px]">
							<label htmlFor="invite-email" className={labelClass}>
								{t("email")}
							</label>
							<input
								id="invite-email"
								type="email"
								placeholder={t("emailPlaceholder")}
								value={email}
								onChange={(e) => { setEmail(e.target.value); }}
								required
								className={fieldClass}
							/>
						</div>

						{/* Workspace */}
						<div className="flex flex-col gap-[7px]">
							<label htmlFor="invite-workspace" className={labelClass}>
								{t("workspace")}
							</label>
							<Select
								id="invite-workspace"
								value={selectedWorkspaceId}
								options={adminWorkspaces.map((workspace) => ({
									value: workspace.id,
									label: workspace.name,
								}))}
								onChange={(nextWorkspaceId) => {
									setWorkspaceId(nextWorkspaceId);
									setTeamId("");
									setTeams([]);
								}}
							/>
						</div>

						{/* Role */}
						<div className="flex flex-col gap-[7px]">
							<label htmlFor="invite-role" className={labelClass}>
								{t("role")}
							</label>
							<Select<Role>
								id="invite-role"
								value={role}
								options={ROLES.map((value) => ({ value, label: tu("roles.label", { role: value }) }))}
								onChange={setRole}
							/>
						</div>

						{/* Team */}
						<div className="flex flex-col gap-[7px]">
							<label htmlFor="invite-team" className={labelClass}>
								{t.rich("team", {
									optional: (chunks) => (
										<span className="font-normal text-meta">{chunks}</span>
									),
								})}
							</label>
							<Select
								id="invite-team"
								value={teamId}
								options={[
									{ value: "", label: t("noTeam") },
									...teams.map((team) => ({ value: team.id, label: team.name })),
								]}
								onChange={setTeamId}
							/>
						</div>

						<DialogFooter>
							<DialogButton
								variant="outline"
								disabled={isLoading}
								onClick={handleClose}
							>
								{tc("cancel")}
							</DialogButton>
							<DialogButton
								type="submit"
								disabled={isLoading || !email.trim() || !selectedWorkspaceId}
							>
								{isLoading ? tc("creating") : t("create")}
							</DialogButton>
						</DialogFooter>
					</form>
				)}
			</DialogContent>
		</Dialog>
	);
}
