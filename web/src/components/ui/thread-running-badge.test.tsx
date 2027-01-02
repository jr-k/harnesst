import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { ThreadRunningBadge } from "@/components/ui/thread-unread-badge";
import { useActiveRunsStore } from "@/stores/active-runs-store";

describe("ThreadRunningBadge", () => {
	beforeEach(() => {
		useActiveRunsStore.setState({
			confirmedThreadIds: [],
			optimisticMarkedAt: {},
		});
	});

	it("follows the runs of any of its conversations", () => {
		render(<ThreadRunningBadge threads={[{ id: "t1" }, { id: "t2" }]} />);
		expect(screen.queryByRole("img")).toBeNull();

		act(() => {
			useActiveRunsStore.setState({ confirmedThreadIds: ["t2"] });
		});
		expect(screen.queryByRole("img")).not.toBeNull();

		act(() => {
			useActiveRunsStore.setState({ confirmedThreadIds: ["other"] });
		});
		expect(screen.queryByRole("img")).toBeNull();
	});

	it("shows a run as soon as it is started here", () => {
		useActiveRunsStore.setState({ optimisticMarkedAt: { t1: Date.now() } });
		render(<ThreadRunningBadge threads={[{ id: "t1" }]} />);
		expect(screen.queryByRole("img")).not.toBeNull();
	});
});
