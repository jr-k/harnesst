"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useMcpOAuth } from "@/components/providers/mcp-oauth-provider";
import * as mcpServersApi from "@/lib/api/resources/mcp-servers";
import { getApiErrorMessage } from "@/lib/api/errors";
import { getTranslator } from "@/i18n/translator";
import type {
	MCPServerAccount,
	MCPServerAccountAuthorization,
} from "@/types/mcp-servers";

interface AccountAuthorizationRequest {
	/** Identifies the pending authorization, e.g. for a spinner. */
	key: string;
	serverId: string;
	/** Shown by the manual (loopback) flow and in error toasts. */
	accountName: string;
	/** Creates or reauthorizes the account. Called after the popup is open. */
	start: () => Promise<MCPServerAccountAuthorization>;
	onConnected: (account: MCPServerAccount) => void;
}

/**
 * Authorizes an additional OAuth account: opens the popup within the click,
 * sends it to the provider, then polls `/is-connected?account_id=` until the
 * callback has stored the account's token.
 */
export function useAccountAuthorization() {
	const { startAuthorization } = useMcpOAuth();
	const [pendingKey, setPendingKey] = useState<string | null>(null);
	const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
	const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	const clear = useCallback(() => {
		if (pollRef.current) clearInterval(pollRef.current);
		if (timeoutRef.current) clearTimeout(timeoutRef.current);
		pollRef.current = null;
		timeoutRef.current = null;
	}, []);

	useEffect(() => clear, [clear]);

	const cancel = useCallback(() => {
		clear();
		setPendingKey(null);
	}, [clear]);

	const authorize = useCallback(
		async (request: AccountAuthorizationRequest): Promise<void> => {
			const t = getTranslator("mcpServers.accounts");
			clear();
			const popup = window.open("", "_blank", "width=600,height=700");
			if (!popup) {
				toast.error(t("popupBlocked"));
				return;
			}
			setPendingKey(request.key);
			let result: MCPServerAccountAuthorization;
			try {
				result = await request.start();
			} catch (error: unknown) {
				popup.close();
				setPendingKey(null);
				toast.error(getApiErrorMessage(error, t("authorizeError")));
				return;
			}
			const { account } = result;
			const accountId = account.id;
			if (!result.authUrl || !accountId) {
				popup.close();
				setPendingKey(null);
				request.onConnected(account);
				return;
			}

			let handled = false;
			const finish = () => {
				if (handled) return;
				handled = true;
				clear();
				if (!popup.closed) popup.close();
				setPendingKey(null);
				request.onConnected({ ...account, connected: true });
			};
			const started = startAuthorization({
				authUrl: result.authUrl,
				redirectMode: result.oauthRedirectMode,
				signInUrl: result.oauthSignInUrl,
				serverId: request.serverId,
				serverName: request.accountName,
				popup,
				onSuccess: finish,
			});
			if (!started) {
				setPendingKey(null);
				return;
			}
			pollRef.current = setInterval(() => {
				void mcpServersApi
					.isMcpServerConnected(request.serverId, accountId)
					.then((connected) => {
						if (connected) finish();
					})
					.catch(() => {
						// Transient: keep polling until the deadline.
					});
			}, 2000);
			timeoutRef.current = setTimeout(
				() => {
					clear();
					if (handled) return;
					handled = true;
					setPendingKey(null);
					toast.error(t("authorizeTimeout", { name: request.accountName }));
				},
				result.oauthRedirectMode === "loopback_manual" ? 600000 : 60000,
			);
		},
		[clear, startAuthorization],
	);

	return { authorize, pendingKey, cancel };
}
