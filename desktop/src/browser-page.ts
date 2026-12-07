/**
 * Runs inside the pages of the conversation browser, in an isolated world
 * (`browser.ts`): page scripts cannot see it, but it shares their DOM. It
 * reads the page for the agent, resolves the refs the agent acts on, and draws
 * what the user sees on top of the page: highlights, the agent's pointer, and
 * the layer that keeps the page to the agent while it works.
 *
 * Serialized with `Function.prototype.toString`, so it must stay
 * self-contained: no imports, no references to anything outside its body.
 */
export function installPageAgent(): void {
	type Highlight = { element: Element; box: HTMLElement; note: HTMLElement | null };
	type Target = { x: number; y: number; covered: string | null };
	const scope = globalThis as unknown as { __harnesst?: unknown };
	if (scope.__harnesst) return;

	const BRAND = "#e38f57";
	const MAX_CHARS = 24_000;
	const SKIPPED = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "META", "LINK"]);
	const ROLES = new Set([
		"button",
		"link",
		"checkbox",
		"radio",
		"switch",
		"tab",
		"menuitem",
		"menuitemcheckbox",
		"menuitemradio",
		"option",
		"combobox",
		"textbox",
		"searchbox",
		"slider",
		"spinbutton",
		"treeitem",
	]);
	const BLOCKS = new Set(["block", "flex", "grid", "list-item", "table", "table-row", "table-cell", "flow-root"]);

	const refs = new Map<string, Element>();
	const highlights: Highlight[] = [];
	let host: HTMLElement | null = null;
	let root: ShadowRoot | null = null;
	let shieldOn = false;
	let frame = 0;

	const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
	const squash = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();

	function layer(): ShadowRoot {
		if (host?.isConnected && root) return root;
		host = document.createElement("harnesst-browser-layer");
		host.style.cssText = "all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;";
		root = host.attachShadow({ mode: "closed" });
		root.innerHTML = `<style>
			* { box-sizing: border-box; }
			.shield { position: fixed; inset: 0; pointer-events: none; }
			.shield.on { pointer-events: auto; cursor: progress; }
			.box { position: fixed; border: 2px solid ${BRAND}; border-radius: 6px;
				box-shadow: 0 0 0 4px rgba(227, 143, 87, 0.25); transition: all 120ms ease-out; }
			.badge { position: absolute; top: -11px; left: -11px; min-width: 20px; height: 20px; padding: 0 6px;
				border-radius: 10px; background: ${BRAND}; color: #fff; font: 600 11px/20px system-ui, sans-serif;
				text-align: center; }
			.note { position: fixed; max-width: 300px; padding: 8px 11px; border-radius: 8px; background: #161616;
				color: #fff; font: 13px/1.4 system-ui, sans-serif; box-shadow: 0 6px 24px rgba(0, 0, 0, 0.25);
				transition: all 120ms ease-out; }
			.pointer { position: fixed; left: 0; top: 0; width: 22px; height: 22px; opacity: 0;
				transition: transform 380ms cubic-bezier(.3, .7, .3, 1), opacity 200ms; }
			.pointer.on { opacity: 1; }
			.ripple { position: fixed; width: 34px; height: 34px; margin: -17px 0 0 -17px; border-radius: 50%;
				border: 2px solid ${BRAND}; animation: ripple 500ms ease-out forwards; }
			@keyframes ripple { from { transform: scale(.3); opacity: 1; } to { transform: scale(1.4); opacity: 0; } }
		</style>
		<div class="shield"></div>
		<div class="marks"></div>
		<svg class="pointer" viewBox="0 0 22 22"><path d="M3 2l15 8.2-6.6 1.6L8 18z" fill="#161616" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
		document.documentElement.appendChild(host);
		applyShield();
		return root;
	}

	function part<T extends Element>(selector: string): T {
		return layer().querySelector(selector) as T;
	}

	function applyShield(): void {
		root?.querySelector(".shield")?.classList.toggle("on", shieldOn);
	}

	new MutationObserver(() => {
		if (host && !host.isConnected) document.documentElement.appendChild(host);
	}).observe(document.documentElement, { childList: true });

	let armed: string | null = null;
	let pressed = false;
	addEventListener(
		"mousedown",
		(event) => {
			if (event.isTrusted) pressed = true;
		},
		true,
	);

	function arm(token: string): void {
		armed = token;
		pressed = false;
	}

	/** Whether input sent since `arm(token)` reached the page; a new document means it did. */
	function landed(token: string): boolean {
		return armed !== token || pressed;
	}

	function visible(element: Element, style: CSSStyleDeclaration): boolean {
		if (element.getAttribute("aria-hidden") === "true") return false;
		return style.display !== "none" && style.visibility !== "hidden" && style.visibility !== "collapse";
	}

	function textOf(ids: string): string {
		return squash(
			ids
				.split(/\s+/)
				.map((id) => document.getElementById(id)?.textContent ?? "")
				.join(" "),
		);
	}

	function nameOf(element: Element): string {
		const aria = element.getAttribute("aria-label");
		if (aria) return squash(aria);
		const labelledBy = element.getAttribute("aria-labelledby");
		if (labelledBy) {
			const text = textOf(labelledBy);
			if (text) return text;
		}
		if (
			element instanceof HTMLInputElement ||
			element instanceof HTMLTextAreaElement ||
			element instanceof HTMLSelectElement
		) {
			const label = element.labels?.[0];
			if (label) return squash(label.innerText);
			if (element instanceof HTMLInputElement && ["button", "submit", "reset"].includes(element.type)) {
				return squash(element.value);
			}
			const placeholder = element.getAttribute("placeholder");
			if (placeholder) return squash(placeholder);
		}
		if (element instanceof HTMLImageElement) return squash(element.alt);
		const text = squash((element as HTMLElement).innerText);
		if (text) return text;
		const title = element.getAttribute("title");
		if (title) return squash(title);
		const image = element.querySelector("img[alt]");
		if (image instanceof HTMLImageElement && image.alt) return squash(image.alt);
		return squash(element.querySelector("svg title")?.textContent);
	}

	function roleOf(element: Element): string | null {
		const role = element.getAttribute("role");
		if (role && ROLES.has(role)) return role;
		if (element instanceof HTMLAnchorElement) return element.hasAttribute("href") ? "link" : null;
		if (element instanceof HTMLButtonElement || element.tagName === "SUMMARY") return "button";
		if (element instanceof HTMLSelectElement) return "select";
		if (element instanceof HTMLTextAreaElement) return "textbox";
		if (element instanceof HTMLInputElement) {
			switch (element.type) {
				case "hidden":
					return null;
				case "button":
				case "submit":
				case "reset":
				case "image":
					return "button";
				case "checkbox":
				case "radio":
				case "range":
				case "file":
					return element.type;
				default:
					return "textbox";
			}
		}
		const editable = element.getAttribute("contenteditable");
		if (editable === "" || editable === "true" || editable === "plaintext-only") return "textbox";
		return null;
	}

	function describe(element: Element, role: string, ref: string): string {
		let line = `- [${ref}] ${role}`;
		const name = nameOf(element);
		if (name) line += ` "${clip(name, 100)}"`;
		if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
			if (element instanceof HTMLInputElement && (element.type === "checkbox" || element.type === "radio")) {
				if (element.checked) line += " checked";
			} else if (element instanceof HTMLInputElement && element.type === "password") {
				if (element.value) line += " (password filled)";
			} else if (element.value) {
				line += ` value="${clip(squash(element.value), 80)}"`;
			}
			if (element.disabled) line += " disabled";
			if (element.required) line += " required";
		} else if (element instanceof HTMLSelectElement) {
			const chosen = Array.from(element.selectedOptions, (option) => squash(option.label));
			if (chosen.length) line += ` selected="${clip(chosen.join(", "), 80)}"`;
			const options = Array.from(element.options, (option) => squash(option.label)).filter(Boolean);
			line += ` options: ${clip(options.slice(0, 15).join(" | "), 300)}`;
			if (options.length > 15) line += ` (+${options.length - 15} more)`;
		} else {
			const checked = element.getAttribute("aria-checked") ?? element.getAttribute("aria-selected");
			if (checked === "true") line += " checked";
			if (element.getAttribute("aria-expanded") === "true") line += " expanded";
			if (element.getAttribute("aria-disabled") === "true" || (element as HTMLButtonElement).disabled) {
				line += " disabled";
			}
		}
		if (element instanceof HTMLAnchorElement && element.href) {
			const url = new URL(element.href, location.href);
			const target = url.origin === location.origin ? `${url.pathname}${url.search}${url.hash}` : url.href;
			line += ` -> ${clip(target, 120)}`;
		}
		const rect = element.getBoundingClientRect();
		if (rect.bottom < 0 || rect.top > innerHeight || rect.right < 0 || rect.left > innerWidth) {
			line += " (off-screen)";
		}
		return line;
	}

	function snapshot(): string {
		refs.clear();
		let count = 0;
		let used = 0;
		let truncated = false;
		let pending = "";
		const lines: string[] = [];
		const push = (line: string) => {
			if (used > MAX_CHARS) {
				truncated = true;
				return;
			}
			lines.push(line);
			used += line.length + 1;
		};
		const flush = () => {
			const text = squash(pending);
			pending = "";
			if (text.length > 1) push(`- text: ${clip(text, 400)}`);
		};
		const walk = (node: Node) => {
			if (truncated) return;
			if (node.nodeType === Node.TEXT_NODE) {
				pending += ` ${node.textContent ?? ""}`;
				return;
			}
			if (!(node instanceof Element) || SKIPPED.has(node.tagName) || node === host) return;
			const style = getComputedStyle(node);
			if (!visible(node, style)) return;
			const role = roleOf(node);
			if (role) {
				flush();
				count += 1;
				const ref = `e${count}`;
				refs.set(ref, node);
				push(describe(node, role, ref));
				return;
			}
			if (/^H[1-6]$/.test(node.tagName)) {
				flush();
				const text = squash((node as HTMLElement).innerText);
				if (text) push(`- heading "${clip(text, 160)}" (${node.tagName.toLowerCase()})`);
				return;
			}
			if (node instanceof HTMLImageElement) {
				if (node.alt) {
					flush();
					push(`- img "${clip(squash(node.alt), 100)}"`);
				}
				return;
			}
			if (node instanceof HTMLIFrameElement) {
				flush();
				const where = node.src ? ` (${clip(node.src, 80)})` : "";
				push(`- frame "${clip(squash(node.title), 80)}"${where}: its content cannot be read`);
				return;
			}
			const block = BLOCKS.has(style.display);
			if (block) flush();
			const children = node.shadowRoot ? node.shadowRoot.childNodes : node.childNodes;
			for (const child of Array.from(children)) walk(child);
			if (block) flush();
		};
		if (document.body) walk(document.body);
		flush();
		const scroller = document.scrollingElement ?? document.documentElement;
		const header = [
			`URL: ${location.href}`,
			`Title: ${document.title}`,
			`Viewport: ${innerWidth}x${innerHeight}, scrolled ${Math.round(scroller.scrollTop)} of ${scroller.scrollHeight} px`,
			"",
		];
		if (!lines.length) lines.push("(the page shows nothing yet)");
		if (truncated) lines.push("... (page truncated: scroll, or work from what is above)");
		return [...header, ...lines].join("\n");
	}

	function element(ref: string): Element {
		const found = refs.get(ref.trim().replace(/^\[|\]$/g, ""));
		if (!found || !found.isConnected) {
			throw new Error(`No element ${ref} on the page any more: take a new snapshot.`);
		}
		return found;
	}

	function label(element: Element): string {
		const role = roleOf(element) ?? element.tagName.toLowerCase();
		const name = nameOf(element);
		return name ? `${role} "${clip(name, 60)}"` : role;
	}

	function target(ref: string): Target {
		const found = element(ref);
		found.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
		const rect = found.getBoundingClientRect();
		const x = Math.min(Math.max(rect.left + rect.width / 2, 1), innerWidth - 1);
		const y = Math.min(Math.max(rect.top + rect.height / 2, 1), innerHeight - 1);
		const hit = document.elementFromPoint(x, y);
		const covered = hit && hit !== host && !found.contains(hit) && !hit.contains(found) ? label(hit) : null;
		return { x: Math.round(x), y: Math.round(y), covered };
	}

	function clickElement(ref: string): string {
		const found = element(ref) as HTMLElement;
		found.click();
		return label(found);
	}

	function focus(ref: string, replace: boolean): string {
		const found = element(ref) as HTMLElement;
		found.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
		found.focus();
		if (replace) {
			if (found instanceof HTMLInputElement || found instanceof HTMLTextAreaElement) {
				found.select();
			} else if (found.isContentEditable) {
				const range = document.createRange();
				range.selectNodeContents(found);
				const selection = getSelection();
				selection?.removeAllRanges();
				selection?.addRange(range);
			}
		}
		return label(found);
	}

	function select(ref: string, values: string[]): string {
		const found = element(ref);
		if (!(found instanceof HTMLSelectElement)) throw new Error(`${ref} is not a select element.`);
		const wanted = values.map((value) => value.trim().toLowerCase());
		const chosen: string[] = [];
		for (const option of Array.from(found.options)) {
			const match =
				wanted.includes(option.value.toLowerCase()) || wanted.includes(squash(option.label).toLowerCase());
			option.selected = match;
			if (match) chosen.push(squash(option.label));
		}
		if (!chosen.length) throw new Error(`None of ${values.join(", ")} is an option of ${ref}.`);
		found.dispatchEvent(new Event("input", { bubbles: true }));
		found.dispatchEvent(new Event("change", { bubbles: true }));
		return chosen.join(", ");
	}

	function scrollable(start: Element | null): Element {
		for (let node = start; node && node !== document.documentElement; node = node.parentElement) {
			const style = getComputedStyle(node);
			if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 4) return node;
		}
		return document.scrollingElement ?? document.documentElement;
	}

	function scroll(direction: string, ref: string | null): string {
		if (ref) {
			element(ref).scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
			return `Scrolled ${ref} into view.`;
		}
		const box = scrollable(document.elementFromPoint(innerWidth / 2, innerHeight / 2));
		const before = box.scrollTop;
		box.scrollBy({ top: (direction === "up" ? -1 : 1) * innerHeight * 0.85, behavior: "instant" });
		return box.scrollTop === before ? `Already at the ${direction === "up" ? "top" : "bottom"}.` : `Scrolled ${direction}.`;
	}

	function place(): void {
		for (const [index, mark] of highlights.entries()) {
			const rect = mark.element.getBoundingClientRect();
			Object.assign(mark.box.style, {
				left: `${rect.left - 4}px`,
				top: `${rect.top - 4}px`,
				width: `${rect.width + 8}px`,
				height: `${rect.height + 8}px`,
				display: mark.element.isConnected ? "block" : "none",
			});
			mark.box.querySelector(".badge")!.textContent = String(index + 1);
			if (mark.note) {
				const below = rect.bottom + 12 + mark.note.offsetHeight < innerHeight;
				const left = Math.min(Math.max(rect.left, 8), innerWidth - mark.note.offsetWidth - 8);
				Object.assign(mark.note.style, {
					left: `${left}px`,
					top: below ? `${rect.bottom + 10}px` : `${Math.max(rect.top - mark.note.offsetHeight - 10, 8)}px`,
					display: mark.element.isConnected ? "block" : "none",
				});
			}
		}
		frame = highlights.length ? requestAnimationFrame(place) : 0;
	}

	function highlight(ref: string, message: string | null): number {
		const found = element(ref);
		found.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
		const marks = part<HTMLElement>(".marks");
		const box = document.createElement("div");
		box.className = "box";
		box.innerHTML = '<span class="badge"></span>';
		marks.appendChild(box);
		let note: HTMLElement | null = null;
		if (message) {
			note = document.createElement("div");
			note.className = "note";
			note.textContent = message;
			marks.appendChild(note);
		}
		highlights.push({ element: found, box, note });
		if (!frame) frame = requestAnimationFrame(place);
		return highlights.length;
	}

	function clearHighlights(): void {
		highlights.length = 0;
		part<HTMLElement>(".marks").replaceChildren();
	}

	function pointer(x: number, y: number): void {
		const arrow = part<SVGElement>(".pointer");
		arrow.classList.add("on");
		arrow.style.transform = `translate(${x - 3}px, ${y - 2}px)`;
	}

	function ripple(x: number, y: number): void {
		const ring = document.createElement("div");
		ring.className = "ripple";
		ring.style.left = `${x}px`;
		ring.style.top = `${y}px`;
		layer().appendChild(ring);
		setTimeout(() => ring.remove(), 600);
	}

	function shield(on: boolean): void {
		shieldOn = on;
		layer();
		applyShield();
	}

	scope.__harnesst = {
		snapshot,
		target,
		arm,
		landed,
		clickElement,
		focus,
		select,
		scroll,
		highlight,
		clearHighlights,
		pointer,
		ripple,
		shield,
	};
}
