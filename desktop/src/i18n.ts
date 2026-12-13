import { app, type Cookie } from "electron";
import { type Mode, readConfig } from "./config";
import { appSession } from "./session";
import type { Messages } from "./locales/en";
import ar from "./locales/ar";
import da from "./locales/da";
import de from "./locales/de";
import el from "./locales/el";
import en from "./locales/en";
import es from "./locales/es";
import fi from "./locales/fi";
import fr from "./locales/fr";
import hi from "./locales/hi";
import it from "./locales/it";
import ja from "./locales/ja";
import ko from "./locales/ko";
import nb from "./locales/nb";
import pl from "./locales/pl";
import pt from "./locales/pt";
import ru from "./locales/ru";
import sv from "./locales/sv";
import th from "./locales/th";
import tr from "./locales/tr";
import vi from "./locales/vi";
import zh from "./locales/zh";

const LANGUAGES = [
	"en",
	"fr",
	"es",
	"it",
	"de",
	"pt",
	"ru",
	"pl",
	"tr",
	"el",
	"ar",
	"hi",
	"zh",
	"ja",
	"ko",
	"th",
	"vi",
	"da",
	"fi",
	"nb",
	"sv",
] as const;
export type Language = (typeof LANGUAGES)[number];

/** Set by the web app when the user picks a language in Settings, and kept in sync by its server. */
const LOCALE_COOKIE = "NEXT_LOCALE";

export type MessageKey = keyof Messages;
export type MessageParams = Record<string, string | number>;

const dictionaries: Record<Language, Messages> = {
	en,
	fr,
	es,
	it,
	de,
	pt,
	ru,
	pl,
	tr,
	el,
	ar,
	hi,
	zh,
	ja,
	ko,
	th,
	vi,
	da,
	fi,
	nb,
	sv,
};

let language: Language = "en";

export function t(key: MessageKey, params: MessageParams = {}, lang: Language = language): string {
	return dictionaries[lang][key].replace(/\{(\w+)\}/g, (match, name: string) => String(params[name] ?? match));
}

/** A label Electron gives a role's menu item, in the app's language; labels it has no translation for stay as they are. */
export function roleLabel(label: string): string {
	const key = (Object.keys(en) as MessageKey[]).find((candidate) => candidate.startsWith("role.") && en[candidate] === label);
	return key ? t(key) : label;
}

/** The launcher page's language and messages, keyed without their `launcher.` prefix. */
export function launcherLocale(): {
	language: Language;
	direction: "ltr" | "rtl";
	messages: Record<string, string>;
} {
	const prefix = "launcher.";
	const messages = Object.entries(dictionaries[language])
		.filter(([key]) => key.startsWith(prefix))
		.map(([key, value]) => [key.slice(prefix.length), value]);
	const direction = language === "ar" ? "rtl" : "ltr";
	return { language, direction, messages: Object.fromEntries(messages) };
}

function supported(tag: string | undefined): Language | null {
	const primary = tag?.toLowerCase().split(/[-_]/)[0];
	// Norwegian arrives as `no` or `nn` as well as `nb`.
	const language = primary === "no" || primary === "nn" ? "nb" : primary;
	return LANGUAGES.find((candidate) => candidate === language) ?? null;
}

function onHost(cookie: Cookie, host: string): boolean {
	const domain = cookie.domain?.replace(/^\./, "");
	return domain !== undefined && (host === domain || host.endsWith(`.${domain}`));
}

/** The language the user picked in the app, in the session of the mode it opens first. */
async function cookieLanguage(): Promise<Language | null> {
	const { mode, serverUrl } = readConfig();
	const host = mode === "remote" && serverUrl ? new URL(serverUrl).hostname : null;
	const modes: Mode[] = mode === "remote" ? ["remote", "local"] : ["local", "remote"];
	for (const candidate of modes) {
		const cookies = await appSession(candidate).cookies.get({ name: LOCALE_COOKIE });
		const valid = cookies.filter((cookie) => supported(cookie.value));
		const cookie = valid.find((found) => host !== null && onHost(found, host)) ?? valid[0];
		if (cookie) return supported(cookie.value);
	}
	return null;
}

function systemLanguage(): Language | null {
	for (const tag of [...app.getPreferredSystemLanguages(), app.getLocale()]) {
		const found = supported(tag);
		if (found) return found;
	}
	return null;
}

async function resolveLanguage(): Promise<Language> {
	const picked = await cookieLanguage().catch(() => null);
	return picked ?? systemLanguage() ?? "en";
}

/**
 * Resolves the language once the app is ready, then follows the app's
 * `NEXT_LOCALE` cookie: `onChange` runs whenever the language it picks changes.
 */
export async function startLanguage(onChange: () => void): Promise<void> {
	language = await resolveLanguage();
	let timer: NodeJS.Timeout | undefined;
	const refresh = async () => {
		const next = await resolveLanguage();
		if (next === language) return;
		language = next;
		onChange();
	};
	for (const mode of ["local", "remote"] as const) {
		appSession(mode).cookies.on("changed", (_event, cookie) => {
			if (cookie.name !== LOCALE_COOKIE) return;
			// Overwriting a cookie removes the old one before adding the new one.
			clearTimeout(timer);
			timer = setTimeout(() => {
				void refresh();
			}, 100);
		});
	}
}
