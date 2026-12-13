"use client";

import { useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { Monitor, Moon, Sun } from "lucide-react";

import type { DropdownItem } from "@/components/ui/dropdown-menu";

/** The light / system / dark switch shown in the account menus. */
export function useThemeMenuItem(): DropdownItem {
	const t = useTranslations("layout.theme");
	const { theme, setTheme } = useTheme();
	return {
		segmented: {
			label: t("label"),
			value: theme === "dark" || theme === "light" ? theme : "system",
			options: [
				{ value: "light", label: t("light"), icon: <Sun /> },
				{ value: "system", label: t("system"), icon: <Monitor /> },
				{ value: "dark", label: t("dark"), icon: <Moon /> },
			],
			onValueChange: setTheme,
		},
	};
}
