"use client";

import { useEffect, useMemo, useState } from "react";
import { LanguageDescription, type LanguageSupport } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { vscodeDarkInit, vscodeLightInit } from "@uiw/codemirror-theme-vscode";
import CodeMirror, { EditorView } from "@uiw/react-codemirror";
import { useTheme } from "next-themes";

import { cn } from "@/lib/utils";

// The same VS Code palettes as the shiki viewer (light-plus / dark-plus), on
// the panel's own background.
const surface = {
	background: "transparent",
	gutterBackground: "transparent",
	fontFamily: "inherit",
};
const lightTheme = vscodeLightInit({ settings: surface });
const darkTheme = vscodeDarkInit({ settings: surface });

const layout = EditorView.theme({
	"&": { height: "100%", fontSize: "12.5px" },
	"&.cm-focused": { outline: "none" },
	".cm-scroller": { fontFamily: "inherit", lineHeight: "1.6" },
	".cm-content": { paddingBlock: "12px" },
	".cm-gutters": { borderRight: "1px solid var(--color-hairline)" },
	".cm-lineNumbers .cm-gutterElement": { paddingInline: "12px 10px" },
});

function useLanguage(path: string): LanguageSupport | undefined {
	const [loaded, setLoaded] = useState<{ path: string; support: LanguageSupport }>();
	useEffect(() => {
		let cancelled = false;
		const name = path.split("/").pop() ?? path;
		LanguageDescription.matchFilename(languages, name)
			?.load()
			.then((support) => {
				if (!cancelled) setLoaded({ path, support });
			})
			.catch(() => {
				// An unknown grammar leaves the file as plain text.
			});
		return () => {
			cancelled = true;
		};
	}, [path]);
	return loaded?.path === path ? loaded.support : undefined;
}

export function CodeEditor({
	path,
	value,
	editable,
	onChange,
	onSave,
	className,
}: {
	path: string;
	value: string;
	editable: boolean;
	onChange: (value: string) => void;
	onSave: () => void;
	className?: string;
}) {
	const { resolvedTheme } = useTheme();
	const language = useLanguage(path);
	const extensions = useMemo(
		() => [
			layout,
			EditorView.contentAttributes.of({ "aria-label": path }),
			...(language ? [language] : []),
		],
		[language, path],
	);

	return (
		<CodeMirror
			value={value}
			height="100%"
			theme={resolvedTheme === "dark" ? darkTheme : lightTheme}
			editable={editable}
			readOnly={!editable}
			basicSetup={{
				autocompletion: false,
				foldGutter: false,
				highlightActiveLine: editable,
				highlightActiveLineGutter: editable,
				tabSize: 4,
			}}
			extensions={extensions}
			onChange={onChange}
			onKeyDown={(event) => {
				if (event.key === "s" && (event.metaKey || event.ctrlKey)) {
					event.preventDefault();
					onSave();
				}
			}}
			className={cn("min-h-0 flex-1 overflow-hidden font-mono", className)}
		/>
	);
}
