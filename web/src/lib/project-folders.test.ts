import { describe, expect, it } from "vitest";
import { groupTriggerThreads, itemsUnderFolder } from "@/lib/project-folders";
import type { ProjectFolder, ProjectThread, ProjectTrigger } from "@/types/projects";

const trigger = (id: string, archived = false): ProjectTrigger => ({
	id,
	name: id,
	triggerType: "schedule",
	folderId: null,
	isActive: !archived,
	archivedAt: archived ? "2027-01-01T00:00:00Z" : null,
	canManage: true,
});

const thread = (id: string, triggerId: string) =>
	({ id, triggerId, triggerName: triggerId }) as ProjectThread;

const groupIds = (entries: ReturnType<typeof groupTriggerThreads>) =>
	entries.map((entry) =>
		entry.kind === "trigger" ? entry.group.triggerId : entry.thread.id,
	);

describe("groupTriggerThreads", () => {
	it("drops an archived trigger with no conversation", () => {
		expect(
			groupIds(groupTriggerThreads([], "p", [trigger("a"), trigger("b", true)])),
		).toEqual(["a"]);
	});

	it("keeps an archived trigger that still has a conversation", () => {
		const [entry] = groupTriggerThreads([thread("t1", "b")], "p", [
			trigger("b", true),
		]);
		expect(entry).toMatchObject({
			kind: "trigger",
			group: { triggerId: "b", trigger: { id: "b" } },
		});
	});

	it("lets the caller choose which empty triggers stay", () => {
		expect(
			groupIds(
				groupTriggerThreads(
					[],
					"p",
					[trigger("a"), trigger("b", true)],
					(item) => item.archivedAt !== null,
				),
			),
		).toEqual(["b"]);
	});
});

describe("itemsUnderFolder", () => {
	const folders = [
		{ id: "a", parentId: null },
		{ id: "b", parentId: "a" },
		{ id: "c", parentId: "b" },
		{ id: "other", parentId: null },
	] as ProjectFolder[];

	it("reaches nested folders and leaves the rest out", () => {
		const items = ["a", "c", "other", null].map((folderId) => ({ folderId }));
		expect(itemsUnderFolder("a", folders, items)).toEqual([
			{ folderId: "a" },
			{ folderId: "c" },
		]);
	});
});
