"use client";

import { useTheme } from "next-themes";
import { Monitor, Moon, Sun } from "lucide-react";

import type { DropdownItem } from "@/components/ui/dropdown-menu";

/** The light / system / dark switch shown in the account menus. */
export function useThemeMenuItem(): DropdownItem {
	const { theme, setTheme } = useTheme();
	return {
		segmented: {
			label: "Theme",
			value: theme === "dark" || theme === "light" ? theme : "system",
			options: [
				{ value: "light", label: "Light", icon: <Sun /> },
				{ value: "system", label: "System", icon: <Monitor /> },
				{ value: "dark", label: "Dark", icon: <Moon /> },
			],
			onValueChange: setTheme,
		},
	};
}
