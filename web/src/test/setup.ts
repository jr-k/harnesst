import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import messages from "@/i18n/messages/en";
import { setActiveIntl } from "@/i18n/translator";

// Components render in English without a provider around each test.
vi.mock("next-intl", async (importOriginal) => {
	const actual = await importOriginal<typeof import("next-intl")>();
	const { default: english } = await import("@/i18n/messages/en");
	return {
		...actual,
		useLocale: () => "en",
		useMessages: () => english,
		useTranslations: (namespace?: string) =>
			actual.createTranslator({
				locale: "en",
				messages: english,
				namespace: namespace as never,
			}),
		useFormatter: () => actual.createFormatter({ locale: "en" }),
	};
});

setActiveIntl("en", messages);

afterEach(() => {
	cleanup();
});
