import { describe, expect, it } from "vitest";

import { matchesTagFilter, resolveTagFilter, tagFilterParams } from "./thread-tags";

const tags = [{ id: "t1", name: "To review", color: "#E17055" }];

describe("resolveTagFilter", () => {
	it("keeps known values and drops a tag that no longer exists", () => {
		expect(resolveTagFilter("any", tags)).toBe("any");
		expect(resolveTagFilter("none", tags)).toBe("none");
		expect(resolveTagFilter("t1", tags)).toBe("t1");
		expect(resolveTagFilter("deleted", tags)).toBe("all");
		expect(resolveTagFilter(null, tags)).toBe("all");
	});
});

describe("matchesTagFilter", () => {
	it("matches by tag, by presence and by absence", () => {
		expect(matchesTagFilter("t1", "t1", tags)).toBe(true);
		expect(matchesTagFilter(null, "t1", tags)).toBe(false);
		expect(matchesTagFilter("t1", "any", tags)).toBe(true);
		expect(matchesTagFilter("t1", "none", tags)).toBe(false);
		expect(matchesTagFilter(undefined, "none", tags)).toBe(true);
		expect(matchesTagFilter(undefined, "all", tags)).toBe(true);
	});

	it("treats someone else's tag as no tag", () => {
		expect(matchesTagFilter("theirs", "any", tags)).toBe(false);
		expect(matchesTagFilter("theirs", "none", tags)).toBe(true);
	});
});

describe("tagFilterParams", () => {
	it("maps each filter to the query the server expects", () => {
		expect(tagFilterParams("all")).toEqual({});
		expect(tagFilterParams("any")).toEqual({ tagged: true });
		expect(tagFilterParams("none")).toEqual({ tagged: false });
		expect(tagFilterParams("t1")).toEqual({ tagId: "t1" });
	});
});
