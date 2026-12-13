export const locales = [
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

export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = "en";

/** Read by the server to render in the user's language. */
export const LOCALE_COOKIE = "NEXT_LOCALE";

/** Each language in its own language, as offered in the settings. */
export const localeNames: Record<Locale, string> = {
	en: "English",
	fr: "Français",
	es: "Español",
	it: "Italiano",
	de: "Deutsch",
	pt: "Português",
	ru: "Русский",
	pl: "Polski",
	tr: "Türkçe",
	el: "Ελληνικά",
	ar: "العربية",
	hi: "हिन्दी",
	zh: "简体中文",
	ja: "日本語",
	ko: "한국어",
	th: "ไทย",
	vi: "Tiếng Việt",
	da: "Dansk",
	fi: "Suomi",
	nb: "Norsk bokmål",
	sv: "Svenska",
};

const rightToLeft: ReadonlySet<Locale> = new Set(["ar"]);

export function localeDirection(locale: Locale): "ltr" | "rtl" {
	return rightToLeft.has(locale) ? "rtl" : "ltr";
}

export function isLocale(value: unknown): value is Locale {
	return typeof value === "string" && (locales as readonly string[]).includes(value);
}

// Norwegian arrives as `no` or `nn` as well as `nb`.
const ALIASES: Record<string, Locale> = { no: "nb", nn: "nb" };

function languageOf(tag: string): string {
	const primary = tag.trim().toLowerCase().split("-")[0];
	return ALIASES[primary] ?? primary;
}

/** The best supported locale for an `Accept-Language` header. */
export function matchAcceptLanguage(header: string | null | undefined): Locale {
	if (!header) return defaultLocale;
	const ranked = header
		.split(",")
		.map((part) => {
			const [tag, ...params] = part.trim().split(";");
			const quality = params
				.map((param) => param.trim())
				.find((param) => param.startsWith("q="));
			return {
				language: languageOf(tag),
				quality: quality ? Number(quality.slice(2)) || 0 : 1,
			};
		})
		.sort((a, b) => b.quality - a.quality);
	const match = ranked.find((entry) => isLocale(entry.language))?.language;
	return isLocale(match) ? match : defaultLocale;
}

export function writeLocaleCookie(locale: Locale) {
	document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; samesite=lax`;
}
