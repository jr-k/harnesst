import { create } from "zustand";
import * as authApi from "@/lib/api/resources/auth";
import * as usersApi from "@/lib/api/resources/users";
import type { CurrentUser, NewConversationAgent } from "@/types/auth";
import type { ModelCredentialSource } from "@/types/models";

interface UserStore {
	user: CurrentUser | null;
	isLoading: boolean;
	isInitialized: boolean;
	notificationsSaving: boolean;
	fetchUser: () => Promise<void>;
	setUser: (user: CurrentUser) => void;
	setNotificationsEnabled: (enabled: boolean) => Promise<void>;
	refreshNotifications: () => Promise<void>;
	setNewConversationAgent: (agent: NewConversationAgent) => Promise<void>;
	setAutoApproveComputerTools: (autoApprove: boolean) => Promise<void>;
	setModelCredentialFallback: (enabled: boolean) => Promise<void>;
	setSideChannelCredentialSource: (
		source: ModelCredentialSource | null,
	) => Promise<void>;
	setWebCredentialSource: (
		source: ModelCredentialSource | null,
	) => Promise<void>;
	logout: () => Promise<void>;
	clearUser: () => void;
}

// Only the latest notification request may write, so a slow response
// cannot overwrite a newer toggle or a newer SSE refresh.
let notificationsRequest = 0;

export const useUserStore = create<UserStore>((set, get) => {
	const applyNotifications = (request: number, enabled: boolean) => {
		if (request !== notificationsRequest) return;
		const user = get().user;
		if (user === null || user.notificationsEnabled === enabled) return;
		set({ user: { ...user, notificationsEnabled: enabled } });
	};

	// Webhook trigger conversations are titled in the owner's timezone, so the
	// server keeps the browser's. A supervising admin's browser is not the user's.
	const syncTimezone = (user: CurrentUser) => {
		const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
		if (!timezone || user.supervision || user.timezone === timezone) return;
		usersApi
			.setTimezone(timezone)
			.then((saved) => {
				const current = get().user;
				if (current?.id === user.id) set({ user: { ...current, timezone: saved } });
			})
			.catch(() => undefined);
	};

	return {
		user: null,
		isLoading: false,
		isInitialized: false,
		notificationsSaving: false,

		fetchUser: async () => {
			if (get().isInitialized || get().isLoading) return;

			set({ isLoading: true });
			try {
				const user = await authApi.getCurrentUser();
				set({ user, isInitialized: true });
				syncTimezone(user);
			} catch {
				set({ user: null, isInitialized: true });
			} finally {
				set({ isLoading: false });
			}
		},

		setUser: (user) => {
			set({ user, isInitialized: true });
			syncTimezone(user);
		},

		setNotificationsEnabled: async (enabled) => {
			const previous = get().user?.notificationsEnabled;
			if (previous === undefined) return;
			const request = ++notificationsRequest;
			set({ notificationsSaving: true });
			applyNotifications(request, enabled);
			try {
				applyNotifications(
					request,
					await usersApi.updateNotificationsEnabled(enabled),
				);
			} catch (error) {
				applyNotifications(request, previous);
				throw error;
			} finally {
				if (request === notificationsRequest) {
					set({ notificationsSaving: false });
				}
			}
		},

		refreshNotifications: async () => {
			if (get().user === null) return;
			const request = ++notificationsRequest;
			try {
				applyNotifications(request, await usersApi.getNotificationsEnabled());
			} finally {
				if (request === notificationsRequest) {
					set({ notificationsSaving: false });
				}
			}
		},

		setNewConversationAgent: async (agent) => {
			const user = get().user;
			if (user === null || user.newConversationAgent === agent) return;
			const previous = user.newConversationAgent;
			const apply = (value: NewConversationAgent) => {
				const current = get().user;
				if (current?.id === user.id) {
					set({ user: { ...current, newConversationAgent: value } });
				}
			};
			apply(agent);
			try {
				apply(await usersApi.updateNewConversationAgent(agent));
			} catch (error) {
				apply(previous);
				throw error;
			}
		},

		// Not optimistic: pending approvals auto-approve once this flips, and the
		// resumed run must already find the preference saved.
		setAutoApproveComputerTools: async (autoApprove) => {
			const user = get().user;
			if (user === null) return;
			const saved = await usersApi.updateComputerApprovals(autoApprove);
			const current = get().user;
			if (current?.id === user.id) {
				set({ user: { ...current, autoApproveComputerTools: saved } });
			}
		},

		setModelCredentialFallback: async (enabled) => {
			const user = get().user;
			if (user === null || user.modelCredentialFallback === enabled) return;
			const previous = user.modelCredentialFallback;
			const apply = (value: boolean) => {
				const current = get().user;
				if (current?.id === user.id) {
					set({ user: { ...current, modelCredentialFallback: value } });
				}
			};
			apply(enabled);
			try {
				apply(await usersApi.updateModelCredentialFallback(enabled));
			} catch (error) {
				apply(previous);
				throw error;
			}
		},

		setSideChannelCredentialSource: async (source) => {
			const user = get().user;
			if (user === null || user.sideChannelCredentialSource === source) return;
			const previous = user.sideChannelCredentialSource;
			const apply = (value: ModelCredentialSource | null) => {
				const current = get().user;
				if (current?.id === user.id) {
					set({ user: { ...current, sideChannelCredentialSource: value } });
				}
			};
			apply(source);
			try {
				apply(await usersApi.updateSideChannelCredentialSource(source));
			} catch (error) {
				apply(previous);
				throw error;
			}
		},

		setWebCredentialSource: async (source) => {
			const user = get().user;
			if (user === null || user.webCredentialSource === source) return;
			const previous = user.webCredentialSource;
			const apply = (value: ModelCredentialSource | null) => {
				const current = get().user;
				if (current?.id === user.id) {
					set({ user: { ...current, webCredentialSource: value } });
				}
			};
			apply(source);
			try {
				apply(await usersApi.updateWebCredentialSource(source));
			} catch (error) {
				apply(previous);
				throw error;
			}
		},

		logout: async () => {
			try {
				await authApi.signOut();
			} finally {
				set({ user: null, isInitialized: false });
				window.location.href = "/auth";
			}
		},

		clearUser: () => {
			set({ user: null, isInitialized: false });
		},
	};
});
