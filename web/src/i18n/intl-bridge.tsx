"use client";

import { useLocale, useMessages } from "next-intl";
import { setActiveIntl } from "./translator";

/** Hands the provider's messages to `getTranslator`, before the app renders. */
export function IntlBridge() {
	setActiveIntl(useLocale(), useMessages());
	return null;
}
