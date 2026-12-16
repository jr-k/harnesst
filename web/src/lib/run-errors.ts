import { getTranslator } from "@/i18n/translator";

// Provider failures are stored on the run as "<label>: <sentence>" by the
// backend (app/runtime/model_errors.py). The label picks the title; anything
// else keeps the generic title and shows the raw text.
const RUN_ERROR_TITLES = {
	"Context window exceeded": "contextWindowExceeded",
	"Model rate limit reached": "rateLimited",
	"Model provider overloaded": "overloaded",
	"Model provider error": "providerError",
	"Model provider unreachable": "unreachable",
	"Model provider rejected the API key": "apiKeyRejected",
	"Model access denied": "accessDenied",
	"Model not found": "notFound",
	"Model request rejected": "requestRejected",
} as const;

type RunErrorTitleKey = (typeof RUN_ERROR_TITLES)[keyof typeof RUN_ERROR_TITLES];

const RUN_ERROR_TITLE_KEYS = new Map<string, RunErrorTitleKey>(
	Object.entries(RUN_ERROR_TITLES),
);

// Runs recorded before the backend mapping carry the raw provider text.
const RAW_CONTEXT_OVERFLOW =
	/prompt is too long|context_length_exceeded|maximum context length/i;

export interface RunErrorDescription {
	title: string;
	detail: string;
	known: boolean;
}

export function describeRunError(error: string): RunErrorDescription {
	const t = getTranslator("lib.runErrors");
	const separator = error.indexOf(": ");
	if (separator > 0) {
		const titleKey = RUN_ERROR_TITLE_KEYS.get(error.slice(0, separator));
		if (titleKey) {
			const detail = error.slice(separator + 2);
			return {
				title: t(titleKey),
				detail: detail.charAt(0).toUpperCase() + detail.slice(1),
				known: true,
			};
		}
	}
	if (RAW_CONTEXT_OVERFLOW.test(error)) {
		return {
			title: t(RUN_ERROR_TITLES["Context window exceeded"]),
			detail: error,
			known: false,
		};
	}
	return { title: t("unknown"), detail: error, known: false };
}
