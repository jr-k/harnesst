import type { Messages } from "next-intl";
import type { Locale } from "./config";

type MessageTree = { [key: string]: string | MessageTree };

const loaders: Record<Locale, () => Promise<{ default: MessageTree }>> = {
	en: () => import("./messages/en"),
	fr: () => import("./messages/fr"),
	es: () => import("./messages/es"),
	it: () => import("./messages/it"),
	de: () => import("./messages/de"),
	pt: () => import("./messages/pt"),
	ru: () => import("./messages/ru"),
	pl: () => import("./messages/pl"),
	tr: () => import("./messages/tr"),
	el: () => import("./messages/el"),
	ar: () => import("./messages/ar"),
	hi: () => import("./messages/hi"),
	zh: () => import("./messages/zh"),
	ja: () => import("./messages/ja"),
	ko: () => import("./messages/ko"),
	th: () => import("./messages/th"),
	vi: () => import("./messages/vi"),
	da: () => import("./messages/da"),
	fi: () => import("./messages/fi"),
	nb: () => import("./messages/nb"),
	sv: () => import("./messages/sv"),
};

/** `translated` over `fallback`, so a message not translated yet reads in English. */
function withFallback(fallback: MessageTree, translated: MessageTree): MessageTree {
	const merged: MessageTree = { ...fallback };
	for (const [key, value] of Object.entries(translated)) {
		const base = fallback[key];
		merged[key] =
			typeof value === "object" && typeof base === "object"
				? withFallback(base, value)
				: value;
	}
	return merged;
}

export async function loadMessages(locale: Locale): Promise<Messages> {
	const english = (await loaders.en()).default;
	if (locale === "en") return english as Messages;
	const translated = (await loaders[locale]()).default;
	return withFallback(english, translated) as Messages;
}
