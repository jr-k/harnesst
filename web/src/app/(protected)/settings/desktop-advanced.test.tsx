import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import DesktopAdvancedSettings from "./desktop-advanced";

function installShell(saved: Record<string, string>, applied = saved) {
	const settings = {
		get: vi.fn().mockResolvedValue({ saved, applied }),
		save: vi.fn((env: Record<string, string>) => Promise.resolve({ saved: env })),
		restart: vi.fn().mockResolvedValue(true),
	};
	Object.defineProperty(window, "harnesstShell", {
		value: { settings },
		configurable: true,
	});
	return settings;
}

afterEach(() => {
	Reflect.deleteProperty(window, "harnesstShell");
});

describe("DesktopAdvancedSettings", () => {
	it("asks for an update when the app has no settings bridge", async () => {
		render(<DesktopAdvancedSettings />);
		expect(
			await screen.findByText("Update Harnesst to change these settings here."),
		).toBeInTheDocument();
	});

	it("groups known variables by section and lists the others", async () => {
		installShell({ AGENT_RECURSION_LIMIT: "1000", OPENAI_BASE_URL: "http://x" });
		render(<DesktopAdvancedSettings />);

		expect(await screen.findByLabelText("Step limit")).toHaveValue("1000");
		for (const title of ["Agents", "Runs", "Triggers", "Diagnostics", "Other variables"]) {
			expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
		}
		expect(screen.getByLabelText("Variable name")).toHaveValue("OPENAI_BASE_URL");
		expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument();
	});

	it("blocks invalid values and saves valid ones", async () => {
		const shell = installShell({});
		render(<DesktopAdvancedSettings />);

		const input = await screen.findByLabelText("Step limit");
		fireEvent.change(input, { target: { value: "abc" } });
		expect(screen.getByText("Enter a whole number.")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

		fireEvent.change(input, { target: { value: "200" } });
		fireEvent.click(screen.getByRole("button", { name: "Save" }));

		await waitFor(() => {
			expect(shell.save).toHaveBeenCalledWith({ AGENT_RECURSION_LIMIT: "200" });
		});
		expect(
			await screen.findByText("Restart the local server to apply your changes"),
		).toBeInTheDocument();
	});

	it("restarts the local server back to this page", async () => {
		const shell = installShell({ LOG_LEVEL: "DEBUG" }, {});
		render(<DesktopAdvancedSettings />);

		fireEvent.click(await screen.findByRole("button", { name: "Restart now" }));
		await waitFor(() => {
			expect(shell.restart).toHaveBeenCalledWith("/settings?tab=profile&section=advanced");
		});
	});

	it("rejects badly named and duplicated variables", async () => {
		installShell({});
		render(<DesktopAdvancedSettings />);

		fireEvent.click(await screen.findByRole("button", { name: "Add variable" }));
		fireEvent.change(screen.getByLabelText("Variable name"), {
			target: { value: "agent_recursion_limit" },
		});
		expect(screen.getByText("Set it in its section above.")).toBeInTheDocument();

		fireEvent.change(screen.getByLabelText("Variable name"), { target: { value: "1BAD" } });
		expect(
			screen.getByText("Capital letters, digits and underscores only."),
		).toBeInTheDocument();
	});
});
