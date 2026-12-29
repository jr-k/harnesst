import { beforeEach, describe, expect, it, vi } from "vitest";

import * as threadsApi from "@/lib/api/resources/threads";
import { useThreadsStore } from "@/stores/threads-store";
import type { Thread } from "@/types/threads";

vi.mock("@/lib/api/resources/threads");

const external = { id: "t1", source: "api" } as Thread;

beforeEach(() => {
	vi.resetAllMocks();
	useThreadsStore.setState({ threads: [], tabThreads: [], total: 0 });
	vi.mocked(threadsApi.listThreads).mockResolvedValue({
		items: [external],
		total: 1,
		limit: 30,
		offset: 0,
	});
});

describe("external threads in the sidebar", () => {
	it.each(["refreshThreads", "pollRecentThreads", "loadMoreThreads"] as const)(
		"%s asks the server for them",
		async (load) => {
			if (load === "loadMoreThreads") useThreadsStore.setState({ total: 1 });
			await useThreadsStore.getState()[load]();
			expect(threadsApi.listThreads).toHaveBeenCalledWith(
				expect.objectContaining({ includeApi: true }),
			);
			expect(useThreadsStore.getState().threads).toEqual([external]);
		},
	);
});
