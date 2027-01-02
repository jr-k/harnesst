import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CommandPalette } from "@/components/layout/command-palette";
import { useCodebasesStore } from "@/stores/codebases-store";
import { useCommandPaletteStore } from "@/stores/command-palette-store";
import { useProjectsStore } from "@/stores/projects-store";
import { useSkillsStore } from "@/stores/skills-store";

const push = vi.fn();
const listThreads = vi.fn();

vi.mock("next/navigation", () => ({
	usePathname: () => "/projects",
	useRouter: () => ({ push }),
}));
vi.mock("@/lib/api/resources/threads", async (importOriginal) => ({
	...(await importOriginal<object>()),
	listThreads: (...args: unknown[]) => listThreads(...args) as unknown,
}));

const press = (key: string, options = {}) =>
	fireEvent.keyDown(screen.getByRole("combobox"), { key, ...options });
const pressed = () =>
	screen
		.getAllByRole("button", { pressed: true })
		.map((button) => button.textContent);

describe("CommandPalette", () => {
	beforeEach(() => {
		Element.prototype.scrollIntoView = vi.fn();
		Element.prototype.scrollTo = vi.fn();
		push.mockReset();
		listThreads.mockReset().mockResolvedValue({
			items: [
				{ id: "t1", agentId: "a1", agentName: "Ops", firstMessageContent: "Veille du jour" },
			],
			total: 1,
		});
		useCommandPaletteStore.setState({ open: false });
		useCodebasesStore.setState({ codebases: [], isInitialized: true });
		useProjectsStore.setState({
			projects: [
				{ id: "p1", name: "Veille", description: "" },
				{ id: "p2", name: "RevOps", description: "" },
			] as never,
		});
		useSkillsStore.setState({
			skills: [{ id: "s1", name: "veille-mensuelle", description: "" }] as never,
		});
		render(<CommandPalette />);
		fireEvent.keyDown(window, { key: "k", metaKey: true });
	});

	it("opens on the browsed section and closes with the same shortcut", () => {
		expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
			"Veille",
			"RevOps",
		]);
		fireEvent.keyDown(window, { key: "k", ctrlKey: true });
		expect(screen.queryByRole("combobox")).toBeNull();
	});

	it("goes through the sections with Tab, both ways", () => {
		expect(pressed()).toEqual(["All"]);
		press("Tab");
		expect(pressed()).toEqual(["Conversations"]);
		press("Tab", { shiftKey: true });
		press("Tab", { shiftKey: true });
		expect(pressed()).toEqual(["Code"]);
	});

	it("searches every section, the browsed one first, and opens the chosen result", async () => {
		fireEvent.change(screen.getByRole("combobox"), { target: { value: "veille" } });
		// The conversations are still loading.
		press("Enter");
		expect(push).not.toHaveBeenCalled();

		await waitFor(() => {
			expect(screen.getAllByRole("option")).toHaveLength(3);
		});
		expect(screen.getAllByRole("option")[0]).toHaveTextContent("Veille");
		press("ArrowDown");
		press("Enter");
		await waitFor(() => {
			expect(push).toHaveBeenCalledWith("/agents/a1/chat/t1");
		});
		expect(useCommandPaletteStore.getState().open).toBe(false);
	});

	it("stays closed over another dialog", () => {
		act(() => {
			useCommandPaletteStore.setState({ open: false });
		});
		const dialog = document.createElement("div");
		dialog.setAttribute("aria-modal", "true");
		document.body.append(dialog);
		fireEvent.keyDown(window, { key: "k", metaKey: true });
		dialog.remove();
		expect(useCommandPaletteStore.getState().open).toBe(false);
	});
});
