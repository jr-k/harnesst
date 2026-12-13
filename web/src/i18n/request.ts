import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { LOCALE_COOKIE, isLocale, matchAcceptLanguage } from "./config";
import { loadMessages } from "./messages";

export default getRequestConfig(async () => {
	const cookieLocale = (await cookies()).get(LOCALE_COOKIE)?.value;
	const locale = isLocale(cookieLocale)
		? cookieLocale
		: matchAcceptLanguage((await headers()).get("accept-language"));
	return { locale, messages: await loadMessages(locale) };
});
