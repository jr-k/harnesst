"use client";

import { useEffect } from "react";
import { useLocale, useMessages } from "next-intl";
import { preloadEnglishMessages } from "./english-labels";
import { setActiveIntl } from "./translator";

/** Hands the provider's messages to `getTranslator`, before the app renders. */
export function IntlBridge() {
	const locale = useLocale();
	setActiveIntl(locale, useMessages());
	useEffect(() => {
		if (locale !== "en") void preloadEnglishMessages();
	}, [locale]);
	return null;
}
