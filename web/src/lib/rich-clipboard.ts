import { marked } from "marked";

// Controls the rendered markdown carries around its content: they must not
// end up in what the user pastes.
const CHROME_SELECTOR = [
	"button",
	"svg",
	"script",
	"style",
	"[aria-hidden='true']",
	"[role='dialog']",
	"[data-streamdown='code-block-header']",
	"[data-streamdown='code-block-actions']",
	"[data-streamdown='mermaid-block-actions']",
	"[data-streamdown='image-overlay']",
	"[data-streamdown='link-safety-modal']",
].join(",");

const KEPT_ATTRIBUTES = new Set(["href", "src", "alt", "start", "colspan", "rowspan"]);

/**
 * Write both flavours, as ChatGPT and Claude do: rich editors (Slack, Notion,
 * Google Docs) read the HTML, markdown-aware ones (Discord) the plain text.
 */
export async function writeRichClipboard(html: string, text: string) {
	if (typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
		try {
			await navigator.clipboard.write([
				new ClipboardItem({
					"text/html": new Blob([html], { type: "text/html" }),
					"text/plain": new Blob([text], { type: "text/plain" }),
				}),
			]);
			return;
		} catch {
			// Some browsers refuse text/html; the plain text still goes through.
		}
	}
	await navigator.clipboard.writeText(text);
}

/** A markdown message, copied as rendered HTML plus its markdown source. */
export function copyMarkdown(markdown: string) {
	const html = marked.parse(markdown, { async: false, gfm: true });
	return writeRichClipboard(html, markdown);
}

/**
 * The current selection inside rendered markdown, as clean HTML and as plain
 * text that keeps list markers. Null when nothing is selected.
 */
export function selectionClipboard(
	selection: Selection,
): { html: string; text: string } | null {
	if (selection.rangeCount === 0 || selection.isCollapsed) return null;
	const container = document.createElement("div");
	for (let index = 0; index < selection.rangeCount; index++) {
		const range = selection.getRangeAt(index);
		const fragment = range.cloneContents();
		// A selection across several items clones the items without their
		// list, which would lose the bullets.
		const common = range.commonAncestorContainer;
		if (common instanceof HTMLUListElement || common instanceof HTMLOListElement) {
			const list = common.cloneNode(false);
			list.appendChild(fragment);
			container.appendChild(list);
		} else {
			container.appendChild(fragment);
		}
	}
	cleanRenderedMarkdown(container);
	return { html: container.innerHTML, text: toPlainText(container) };
}

function cleanRenderedMarkdown(root: HTMLElement) {
	for (const element of root.querySelectorAll(CHROME_SELECTOR)) element.remove();
	// Streamdown renders bold as a styled span, which loses it once unstyled.
	for (const span of root.querySelectorAll("[data-streamdown='strong']")) {
		const strong = document.createElement("strong");
		strong.append(...span.childNodes);
		span.replaceWith(strong);
	}
	for (const element of root.querySelectorAll("*")) {
		for (const { name } of [...element.attributes]) {
			if (!KEPT_ATTRIBUTES.has(name)) element.removeAttribute(name);
		}
	}
}

function toPlainText(root: HTMLElement): string {
	return render(root, 0)
		.replace(/[ \t]+\n/g, "\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

function render(node: Node, depth: number): string {
	if (node.nodeType === Node.TEXT_NODE) {
		const text = node.textContent ?? "";
		// Formatting newlines between rendered blocks, not content.
		return /^\s*\n\s*$/.test(text) ? "" : text;
	}
	if (!(node instanceof HTMLElement)) return "";
	const inner = () =>
		[...node.childNodes].map((child) => render(child, depth)).join("");
	switch (node.tagName) {
		case "BR":
			return "\n";
		case "UL":
		case "OL": {
			const start = Number(node.getAttribute("start")) || 1;
			const items = [...node.children]
				.filter((child) => child.tagName === "LI")
				.map((item, index) => {
					// A selection starting in a sub-list clones its parent item empty.
					const onlyNested = [...item.childNodes].every(
						(child) =>
							child instanceof HTMLUListElement ||
							child instanceof HTMLOListElement ||
							!child.textContent?.trim(),
					);
					if (onlyNested) {
						return [...item.childNodes]
							.map((child) => render(child, depth))
							.join("")
							.trim();
					}
					const marker = node.tagName === "OL" ? `${start + index}. ` : "- ";
					const body = [...item.childNodes]
						.map((child) => render(child, depth + 1))
						.join("")
						.trim();
					return `${"  ".repeat(depth)}${marker}${body}`;
				});
			return `\n${items.join("\n")}\n`;
		}
		case "PRE":
			return `\n\`\`\`\n${(node.textContent ?? "").replace(/\n$/, "")}\n\`\`\`\n`;
		case "CODE":
			return `\`${node.textContent ?? ""}\``;
		case "STRONG":
		case "B":
			return `**${inner()}**`;
		case "EM":
		case "I":
			return `_${inner()}_`;
		case "DEL":
		case "S":
			return `~~${inner()}~~`;
		case "A": {
			const href = node.getAttribute("href");
			const label = inner();
			return href && href !== label ? `[${label}](${href})` : label;
		}
		case "H1":
		case "H2":
		case "H3":
		case "H4":
		case "H5":
		case "H6":
			return `\n${"#".repeat(Number(node.tagName[1]))} ${inner().trim()}\n`;
		case "BLOCKQUOTE":
			return `\n${inner()
				.trim()
				.split("\n")
				.map((line) => `> ${line}`)
				.join("\n")}\n`;
		case "HR":
			return "\n---\n";
		case "TR":
			return `\n${[...node.children].map((cell) => render(cell, depth).trim()).join(" | ")}`;
		case "TABLE":
		case "P":
		case "DIV":
		case "SECTION":
			return `\n${inner()}\n`;
		default:
			return inner();
	}
}
