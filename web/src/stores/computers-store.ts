import { create } from "zustand";
import * as computersApi from "@/lib/api/resources/computers";
import type { Computer } from "@/lib/api/resources/computers";
import { isDesktop } from "@/lib/desktop";

interface ComputersState {
	computers: Computer[];
	isInitialized: boolean;
	fetchComputers: () => Promise<void>;
	refreshComputers: () => Promise<void>;
	removeComputer: (computerId: string) => Promise<void>;
	setComputer: (computer: Computer) => void;
}

let inflight: Promise<void> | null = null;

/** The user's computers connected from the desktop app. They belong to the
 * user, not to a workspace, and do not exist in the desktop app itself. */
export const useComputersStore = create<ComputersState>((set, get) => ({
	computers: [],
	isInitialized: false,
	fetchComputers: async () => {
		if (isDesktop || get().isInitialized) return;
		await get().refreshComputers();
	},
	refreshComputers: async () => {
		inflight ??= computersApi
			.listComputers()
			.then((computers) => {
				set({ computers, isInitialized: true });
			})
			.finally(() => {
				inflight = null;
			});
		await inflight;
	},
	removeComputer: async (computerId) => {
		await computersApi.removeComputer(computerId);
		set({ computers: get().computers.filter(({ id }) => id !== computerId) });
	},
	setComputer: (computer) => {
		set({
			computers: get().computers.map((item) => (item.id === computer.id ? computer : item)),
		});
	},
}));
