import { getTranslator } from "@/i18n/translator";
import type { WorkspaceRole } from "@/types/users";

export function userRoleLabel(user: {
	isInstanceOwner: boolean;
	role: WorkspaceRole;
}): string {
	const t = getTranslator("lib");
	return user.isInstanceOwner ? t("roles.owner") : t(`roles.${user.role}`);
}

export function workspaceRoleLabel(role: WorkspaceRole): string {
	return getTranslator("lib")(`roles.${role}`);
}
