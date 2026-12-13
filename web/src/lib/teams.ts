import { getActiveLocale } from "@/i18n/translator";
import type { Team } from "@/types/users";

/** Alphabetical, unresolved teams last: the order every list of team dots shares. */
export function compareTeams(a: Team | undefined, b: Team | undefined): number {
	if (!a || !b) return Number(!a) - Number(!b);
	return a.name.localeCompare(b.name, getActiveLocale(), { sensitivity: "base" });
}
