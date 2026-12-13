import {
	createTranslator,
	type Messages,
	type NamespaceKeys,
	type NestedKeyOf,
} from "next-intl";
import { type Locale, defaultLocale } from "./config";

type Namespace = NamespaceKeys<Messages, NestedKeyOf<Messages>>;

let active: { locale: Locale; messages: Messages } | null = null;
let translators = new Map<string, unknown>();

/** Called by `IntlBridge` with the provider's locale and messages. */
export function setActiveIntl(locale: Locale, messages: Messages) {
	if (active?.locale === locale && active.messages === messages) return;
	active = { locale, messages };
	translators = new Map();
}

/** The interface language, for code that runs outside React. */
export function getActiveLocale(): Locale {
	return active?.locale ?? defaultLocale;
}

/**
 * `useTranslations` for stores, helpers and event handlers. Call it where the
 * text is produced, never at module scope: messages arrive with the first
 * render.
 */
export function getTranslator<N extends Namespace>(namespace: N) {
	const cached = translators.get(namespace);
	if (cached) return cached as ReturnType<typeof createTranslator<Messages, N>>;
	const translator = createTranslator<Messages, N>({
		locale: getActiveLocale(),
		messages: active?.messages,
		namespace,
		onError: () => undefined,
	});
	if (active) translators.set(namespace, translator);
	return translator;
}
