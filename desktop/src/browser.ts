import crypto from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import {
	app,
	type BrowserWindow,
	type IpcMainInvokeEvent,
	ipcMain,
	Notification,
	nativeImage,
	session as electronSession,
	type Session,
	WebContentsView,
} from "electron";
import { installPageAgent } from "./browser-page";
import { type MessageKey, type MessageParams, t } from "./i18n";
import { delay } from "./processes";

/**
 * The browser an agent drives next to a conversation, one per conversation.
 *
 * Each is a `WebContentsView` the chat page places over its side panel
 * (`attach`), so the user follows every step. Agents reach it through a
 * control API on the loopback interface, which the Browser MCP server calls
 * (`backend/app/desktop/browser_mcp.py`, run by the local backend or by the
 * bridge of a computer connected to a server). Pages share one persistent
 * session of their own: what the user signs in to stays signed in, apart
 * from the app's own session.
 */

const PARTITION = "persist:browser";
const WORLD_ID = 1999;
const MAX_SESSIONS = 6;
const DEFAULT_BOUNDS = { x: 0, y: 0, width: 1280, height: 800 };
const LOAD_TIMEOUT_MS = 30_000;
const SETTLE_TIMEOUT_MS = 10_000;
const INPUT_SETTLE_MS = 150;
const MAX_BODY_BYTES = 1024 * 1024;
const SCREENSHOT_WIDTH = 1280;
const THREAD_ID = /^[0-9a-f-]{36}$/i;
const PAGE_AGENT = `(${installPageAgent.toString()})();`;

export type Control = "agent" | "user";

export interface BrowserState {
	threadId: string;
	url: string;
	title: string;
	loading: boolean;
	canGoBack: boolean;
	canGoForward: boolean;
	control: Control;
	/** What the agent asked the user to do, while it waits for the browser back. */
	handOver: string | null;
	/** The agent is acting right now. */
	busy: boolean;
	closed?: boolean;
}

interface Rect {
	x: number;
	y: number;
	width: number;
	height: number;
}

interface Target {
	x: number;
	y: number;
	covered: string | null;
}

class ActionError extends Error {}

/** An address that cannot be opened: in English for the agent, `localized` for the user. */
class UrlError extends ActionError {
	constructor(
		private readonly key: MessageKey,
		private readonly params: MessageParams = {},
	) {
		super(t(key, params, "en"));
	}

	get localized(): string {
		return t(this.key, this.params);
	}
}

interface Key {
	key: string;
	code: string;
	keyCode: number;
	text?: string;
}

const ENTER: Key = { key: "Enter", code: "Enter", keyCode: 13, text: "\r" };
const ESCAPE: Key = { key: "Escape", code: "Escape", keyCode: 27 };
const SPACE: Key = { key: " ", code: "Space", keyCode: 32, text: " " };
const UP: Key = { key: "ArrowUp", code: "ArrowUp", keyCode: 38 };
const DOWN: Key = { key: "ArrowDown", code: "ArrowDown", keyCode: 40 };
const LEFT: Key = { key: "ArrowLeft", code: "ArrowLeft", keyCode: 37 };
const RIGHT: Key = { key: "ArrowRight", code: "ArrowRight", keyCode: 39 };

const KEYS: Record<string, Key> = {
	enter: ENTER,
	return: ENTER,
	escape: ESCAPE,
	esc: ESCAPE,
	tab: { key: "Tab", code: "Tab", keyCode: 9 },
	backspace: { key: "Backspace", code: "Backspace", keyCode: 8 },
	delete: { key: "Delete", code: "Delete", keyCode: 46 },
	space: SPACE,
	" ": SPACE,
	arrowup: UP,
	arrowdown: DOWN,
	arrowleft: LEFT,
	arrowright: RIGHT,
	up: UP,
	down: DOWN,
	left: LEFT,
	right: RIGHT,
	home: { key: "Home", code: "Home", keyCode: 36 },
	end: { key: "End", code: "End", keyCode: 35 },
	pageup: { key: "PageUp", code: "PageUp", keyCode: 33 },
	pagedown: { key: "PageDown", code: "PageDown", keyCode: 34 },
};

/** DevTools modifier bits. */
const MODIFIERS: Record<string, number> = {
	alt: 1,
	option: 1,
	control: 2,
	ctrl: 2,
	meta: 4,
	cmd: 4,
	command: 4,
	shift: 8,
};
const SHIFT = 8;

function keyFor(name: string): Key {
	const known = KEYS[name.toLowerCase()];
	if (known) return known;
	if (name.length !== 1) throw new ActionError(`Unknown key: ${name}`);
	const upper = name.toUpperCase();
	if (/[A-Z]/.test(upper)) return { key: name, code: `Key${upper}`, keyCode: upper.charCodeAt(0), text: name };
	if (/[0-9]/.test(name)) return { key: name, code: `Digit${name}`, keyCode: name.charCodeAt(0), text: name };
	return { key: name, code: "", keyCode: 0, text: name };
}

function normalizeUrl(value: string): string {
	const text = value.trim();
	if (!text) throw new UrlError("browser.urlEmpty");
	const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
	let url: URL;
	try {
		url = new URL(withScheme);
	} catch {
		throw new UrlError("browser.urlInvalid", { url: value });
	}
	if (!["http:", "https:"].includes(url.protocol) && url.href !== "about:blank") {
		throw new UrlError("browser.urlScheme");
	}
	return url.href;
}

function errorMessage(error: unknown): string {
	const text = error instanceof Error ? error.message : String(error);
	// executeJavaScript wraps what the page agent throws.
	return text.replace(/^Error invoking remote method '[^']+': /, "").replace(/^(Uncaught )?Error: /, "");
}

class ConversationBrowser {
	readonly view: WebContentsView;
	control: Control = "agent";
	handOver: string | null = null;
	busy = 0;
	visible = false;
	usedAt = Date.now();
	/** The app page that last showed this browser, to bring it back from a notification. */
	pageUrl: string | null = null;
	private releaseHandOver: ((note: string | null) => void) | null = null;
	private queue: Promise<unknown> = Promise.resolve();
	private synthetic = false;
	private loadError: string | null = null;

	constructor(
		readonly threadId: string,
		browserSession: Session,
		private readonly onChange: (browser: ConversationBrowser) => void,
	) {
		this.view = new WebContentsView({
			webPreferences: {
				session: browserSession,
				sandbox: true,
				contextIsolation: true,
				nodeIntegration: false,
				backgroundThrottling: false,
				spellcheck: true,
			},
		});
		this.view.setBounds(DEFAULT_BOUNDS);
		this.view.setVisible(false);
		const contents = this.view.webContents;
		contents.setWindowOpenHandler(({ url }) => {
			if (/^https?:/i.test(url)) void contents.loadURL(url);
			return { action: "deny" };
		});
		contents.on("will-navigate", (event, url) => {
			if (!/^(https?|about|data|blob):/i.test(url)) event.preventDefault();
		});
		contents.on("before-input-event", (event) => {
			if (this.control === "agent" && !this.synthetic) event.preventDefault();
		});
		contents.on("dom-ready", () => {
			void this.page("shield", this.control === "agent").catch(() => undefined);
		});
		contents.on("did-fail-load", (_event, code, description, url, isMainFrame) => {
			if (isMainFrame && code !== -3) this.loadError = `${url} could not be loaded (${description}).`;
		});
		for (const event of [
			"did-start-loading",
			"did-stop-loading",
			"did-navigate",
			"did-navigate-in-page",
			"page-title-updated",
		] as const) {
			contents.on(event as "did-stop-loading", () => this.onChange(this));
		}
	}

	get state(): BrowserState {
		const contents = this.view.webContents;
		const history = contents.navigationHistory;
		return {
			threadId: this.threadId,
			url: contents.getURL(),
			title: contents.getTitle(),
			loading: contents.isLoading(),
			canGoBack: history.canGoBack(),
			canGoForward: history.canGoForward(),
			control: this.control,
			handOver: this.handOver,
			busy: this.busy > 0,
		};
	}

	/** One agent action at a time, in order. */
	run<T>(work: () => Promise<T>): Promise<T> {
		const next = this.queue.then(async () => {
			this.busy += 1;
			this.usedAt = Date.now();
			this.onChange(this);
			try {
				return await work();
			} finally {
				this.busy -= 1;
				this.onChange(this);
			}
		});
		this.queue = next.catch(() => undefined);
		return next;
	}

	async page<T>(method: string, ...args: unknown[]): Promise<T> {
		// A script that throws reaches us without its message: hand it back as a value.
		const call = `${PAGE_AGENT} (() => {
			try { return { value: globalThis.__harnesst.${method}(...${JSON.stringify(args)}) }; }
			catch (error) { return { error: String(error && error.message || error) }; }
		})();`;
		let result: { value?: T; error?: string };
		try {
			result = await this.view.webContents.executeJavaScriptInIsolatedWorld(WORLD_ID, [{ code: call }]);
		} catch (error) {
			throw new ActionError(errorMessage(error));
		}
		if (result?.error) throw new ActionError(result.error);
		return result?.value as T;
	}

	private hasPage(): boolean {
		const url = this.view.webContents.getURL();
		return url !== "" && url !== "about:blank";
	}

	requireAgentControl(): void {
		if (this.control === "user") {
			throw new ActionError(
				"The user has taken over the browser. Call hand_over to wait for them, or ask them in the conversation.",
			);
		}
	}

	async settle(): Promise<void> {
		await delay(250);
		const deadline = Date.now() + SETTLE_TIMEOUT_MS;
		while (this.view.webContents.isLoading() && Date.now() < deadline) await delay(100);
		await delay(150);
	}

	async snapshot(prefix = ""): Promise<string> {
		if (!this.hasPage()) return `${prefix}The browser is empty: open a page with navigate.`;
		const text = await this.page<string>("snapshot");
		return prefix ? `${prefix}\n\n${text}` : text;
	}

	async navigate(url: string): Promise<string> {
		const target = normalizeUrl(url);
		this.loadError = null;
		await Promise.race([this.view.webContents.loadURL(target).catch(() => undefined), delay(LOAD_TIMEOUT_MS)]);
		await this.settle();
		const failed = this.loadError;
		this.loadError = null;
		return this.snapshot(failed ?? "");
	}

	private async withInput(send: () => void | Promise<void>): Promise<void> {
		this.synthetic = true;
		try {
			await send();
		} finally {
			this.synthetic = false;
		}
	}

	async click(ref: string): Promise<string> {
		const target = await this.page<Target>("target", ref);
		await this.page("pointer", target.x, target.y);
		await delay(400);
		let note = "";
		if (target.covered) {
			const name = await this.page<string>("clickElement", ref);
			note = `Clicked ${name} directly: ${target.covered} covered it on screen.`;
		} else {
			await this.page("shield", false);
			const { x, y } = target;
			const token = crypto.randomUUID();
			await this.page("arm", token);
			await this.withInput(async () => {
				await this.devtools("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
				const press = { x, y, button: "left", clickCount: 1 };
				await this.devtools("Input.dispatchMouseEvent", { type: "mousePressed", buttons: 1, ...press });
				await this.devtools("Input.dispatchMouseEvent", { type: "mouseReleased", buttons: 0, ...press });
				// What the click starts (a navigation, a handler's own timer)
				// gets a moment before the layer comes back.
				await delay(INPUT_SETTLE_MS);
			});
			// A window macOS considers hidden (behind others, on another
			// space) drops pointer input: the element is clicked directly.
			if (!(await this.page<boolean>("landed", token).catch(() => true))) {
				await this.page("clickElement", ref);
			}
			await this.page("ripple", x, y).catch(() => undefined);
			await this.page("shield", this.control === "agent").catch(() => undefined);
		}
		await this.settle();
		return this.snapshot(note || "Clicked.");
	}

	async type(ref: string, text: string, submit: boolean, replace: boolean): Promise<string> {
		const target = await this.page<Target>("target", ref);
		await this.page("pointer", target.x, target.y);
		const name = await this.page<string>("focus", ref, replace);
		await this.withInput(async () => {
			if (text) {
				await this.devtools("Input.insertText", { text });
			} else if (replace) {
				await this.sendKey(KEYS.backspace, 0);
			}
		});
		if (submit) await this.pressKey("Enter");
		await this.settle();
		return this.snapshot(`Typed into ${name}.`);
	}

	async pressKey(combo: string): Promise<void> {
		const parts = combo.split("+").map((part) => part.trim());
		const key = keyFor(parts.pop() || "+");
		let modifiers = 0;
		for (const part of parts) {
			const bit = MODIFIERS[part.toLowerCase()];
			if (bit === undefined) throw new ActionError(`Unknown modifier: ${part}`);
			modifiers |= bit;
		}
		await this.withInput(() => this.sendKey(key, modifiers));
	}

	private async sendKey(key: Key, modifiers: number): Promise<void> {
		// A shortcut types nothing: only a bare or shifted key carries its text.
		const text = (modifiers & ~SHIFT) === 0 ? key.text : undefined;
		const event = {
			modifiers,
			key: key.key,
			code: key.code,
			windowsVirtualKeyCode: key.keyCode,
			nativeVirtualKeyCode: key.keyCode,
		};
		await this.devtools("Input.dispatchKeyEvent", {
			type: text ? "keyDown" : "rawKeyDown",
			text,
			unmodifiedText: text,
			...event,
		});
		await this.devtools("Input.dispatchKeyEvent", { type: "keyUp", ...event });
	}

	/**
	 * DevTools input reaches the page whichever window has the OS focus
	 * (usually the chat), where `sendInputEvent` can be dropped.
	 */
	private async devtools<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T> {
		const devtools = this.view.webContents.debugger;
		if (!devtools.isAttached()) {
			devtools.attach("1.3");
			// Keys go to the focused element of a page that has focus, which
			// the browser rarely has: the user is in the chat beside it.
			await devtools.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });
		}
		return (await devtools.sendCommand(method, params)) as T;
	}

	async capture(): Promise<Electron.NativeImage> {
		let image: Electron.NativeImage;
		try {
			image = await this.view.webContents.capturePage(undefined, { stayHidden: !this.visible });
			if (image.isEmpty()) throw new Error("empty capture");
		} catch {
			// A view the compositor is not drawing (hidden, or its window
			// covered) has no frame to copy; DevTools renders one.
			image = await this.renderPage();
		}
		const { width } = image.getSize();
		return width > SCREENSHOT_WIDTH ? image.resize({ width: SCREENSHOT_WIDTH }) : image;
	}

	private async renderPage(): Promise<Electron.NativeImage> {
		try {
			const { data } = await this.devtools<{ data: string }>("Page.captureScreenshot", { format: "png" });
			return nativeImage.createFromBuffer(Buffer.from(data, "base64"));
		} catch (error) {
			throw new ActionError(`The page could not be captured: ${errorMessage(error)}`);
		}
	}

	async takeOver(): Promise<void> {
		this.control = "user";
		await this.page("shield", false).catch(() => undefined);
		this.onChange(this);
	}

	/** The user gives the browser back, with what they want the agent to know. */
	async giveBack(note: string | null): Promise<void> {
		this.control = "agent";
		this.handOver = null;
		const release = this.releaseHandOver;
		this.releaseHandOver = null;
		await this.page("shield", true).catch(() => undefined);
		this.onChange(this);
		release?.(note);
	}

	async waitForUser(message: string, timeoutMs: number): Promise<string> {
		this.handOver = message;
		await this.takeOver();
		const note = await new Promise<string | null | undefined>((resolve) => {
			const timer = setTimeout(() => resolve(undefined), timeoutMs);
			this.releaseHandOver = (value) => {
				clearTimeout(timer);
				resolve(value);
			};
		});
		if (note === undefined) {
			this.handOver = null;
			this.onChange(this);
			return this.snapshot(
				"The user did not hand the browser back in time; they may still be using it. Ask them in the conversation before acting.",
			);
		}
		const said = note?.trim() ? `The user handed the browser back and said: ${note.trim()}` : "The user handed the browser back.";
		return this.snapshot(said);
	}

	destroy(): void {
		this.releaseHandOver?.(null);
		this.releaseHandOver = null;
		if (!this.view.webContents.isDestroyed()) this.view.webContents.close();
	}
}

type Command = "back" | "forward" | "reload" | "navigate" | "take_over" | "give_back" | "close";

export class BrowserHost {
	private server: http.Server | null = null;
	private readonly token = crypto.randomBytes(32).toString("hex");
	private readonly browsers = new Map<string, ConversationBrowser>();
	private window: BrowserWindow | null = null;
	private browserSession: Session | null = null;
	private url = "";

	/** Where the Browser MCP server reaches this host, for the processes the app starts. */
	env(): Record<string, string> {
		return this.url ? { HARNESST_BROWSER_URL: this.url, HARNESST_BROWSER_TOKEN: this.token } : {};
	}

	async start(trusted: (event: IpcMainInvokeEvent) => boolean): Promise<void> {
		this.browserSession = electronSession.fromPartition(PARTITION);
		this.browserSession.setPermissionRequestHandler((_contents, permission, callback) => {
			callback(permission === "fullscreen" || permission === "clipboard-sanitized-write");
		});
		this.browserSession.on("will-download", (_event, item) => {
			item.setSavePath(path.join(app.getPath("downloads"), item.getFilename()));
		});
		this.registerIpc(trusted);
		const server = http.createServer((request, response) => {
			void this.handle(request, response);
		});
		await new Promise<void>((resolve, reject) => {
			server.once("error", reject);
			server.listen(0, "127.0.0.1", () => resolve());
		});
		this.server = server;
		this.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	}

	/** The app window the browsers are shown in. */
	setWindow(window: BrowserWindow | null): void {
		if (this.window === window) return;
		for (const browser of this.browsers.values()) {
			this.detach(browser);
			browser.visible = false;
			browser.view.setVisible(false);
		}
		this.window = window;
		if (!window) return;
		for (const browser of this.browsers.values()) window.contentView.addChildView(browser.view);
		// A reload or another page of the app: no browser may stay drawn over it.
		window.webContents.on("did-start-navigation", (details) => {
			if (details.isMainFrame && !details.isSameDocument) this.hideAll();
		});
		window.on("closed", () => {
			if (this.window === window) this.setWindow(null);
		});
	}

	/** Every conversation's browser closes: the app changes server or stops. */
	closeAll(): void {
		for (const browser of this.browsers.values()) {
			this.detach(browser);
			browser.destroy();
		}
		this.browsers.clear();
	}

	private detach(browser: ConversationBrowser): void {
		if (this.window && !this.window.isDestroyed()) this.window.contentView.removeChildView(browser.view);
	}

	stop(): void {
		this.closeAll();
		this.server?.close();
		this.server = null;
	}

	private hideAll(): void {
		for (const browser of this.browsers.values()) {
			if (!browser.visible) continue;
			browser.visible = false;
			browser.view.setVisible(false);
		}
	}

	private publish(browser: ConversationBrowser, extra: Partial<BrowserState> = {}): void {
		const contents = this.window?.webContents;
		if (!contents || contents.isDestroyed()) return;
		contents.send("browser:state", { ...browser.state, ...extra });
	}

	private open(threadId: string): ConversationBrowser {
		const existing = this.browsers.get(threadId);
		if (existing) return existing;
		if (!this.browserSession) throw new ActionError("The browser is not ready.");
		if (this.browsers.size >= MAX_SESSIONS) {
			const oldest = [...this.browsers.values()]
				.filter((browser) => browser.handOver === null && browser.busy === 0)
				.sort((a, b) => a.usedAt - b.usedAt)[0];
			if (oldest) this.close(oldest.threadId);
		}
		const browser = new ConversationBrowser(threadId, this.browserSession, (changed) => this.publish(changed));
		this.browsers.set(threadId, browser);
		this.window?.contentView.addChildView(browser.view);
		this.publish(browser);
		return browser;
	}

	private close(threadId: string): void {
		const browser = this.browsers.get(threadId);
		if (!browser) return;
		this.browsers.delete(threadId);
		const state = browser.state;
		this.detach(browser);
		browser.destroy();
		const contents = this.window?.webContents;
		if (contents && !contents.isDestroyed()) contents.send("browser:state", { ...state, closed: true });
	}

	private notifyHandOver(browser: ConversationBrowser, message: string): void {
		const window = this.window;
		if (!Notification.isSupported() || (window?.isFocused() && browser.visible)) return;
		const notification = new Notification({ title: t("browser.handOverTitle"), body: message });
		notification.on("click", () => {
			if (!window || window.isDestroyed()) return;
			window.show();
			window.focus();
			if (browser.pageUrl && window.webContents.getURL() !== browser.pageUrl) {
				void window.webContents.loadURL(browser.pageUrl);
			}
		});
		notification.show();
	}

	private async act(threadId: string, action: string, params: Record<string, unknown>): Promise<unknown> {
		const text = (value: unknown) => (typeof value === "string" ? value : "");
		const existing = this.browsers.get(threadId);
		if (action === "snapshot" && !existing) return { text: "The browser is not open: open a page with navigate." };
		if (action === "clear_highlights" && !existing) return { text: "Nothing is highlighted." };
		const browser = existing ?? this.open(threadId);
		return browser.run(async () => {
			switch (action) {
				case "navigate":
					browser.requireAgentControl();
					return { text: await browser.navigate(text(params.url)) };
				case "snapshot":
					return { text: await browser.snapshot() };
				case "screenshot": {
					const image = await browser.capture();
					const { width, height } = image.getSize();
					return {
						text: `Screenshot of ${browser.view.webContents.getURL()} (${width}x${height}).`,
						image: image.toPNG().toString("base64"),
					};
				}
				case "click":
					browser.requireAgentControl();
					return { text: await browser.click(text(params.ref)) };
				case "type":
					browser.requireAgentControl();
					return {
						text: await browser.type(
							text(params.ref),
							text(params.text),
							params.submit === true,
							params.replace !== false,
						),
					};
				case "select": {
					browser.requireAgentControl();
					const values = Array.isArray(params.values) ? params.values.map(String) : [];
					const chosen = await browser.page<string>("select", text(params.ref), values);
					await browser.settle();
					return { text: await browser.snapshot(`Selected ${chosen}.`) };
				}
				case "press_key":
					browser.requireAgentControl();
					await browser.pressKey(text(params.key));
					await browser.settle();
					return { text: await browser.snapshot(`Pressed ${text(params.key)}.`) };
				case "scroll": {
					const done = await browser.page<string>("scroll", text(params.direction) || "down", text(params.ref) || null);
					await delay(200);
					return { text: await browser.snapshot(done) };
				}
				case "back":
					browser.requireAgentControl();
					if (!browser.view.webContents.navigationHistory.canGoBack()) {
						return { text: await browser.snapshot("There is no previous page.") };
					}
					browser.view.webContents.navigationHistory.goBack();
					await browser.settle();
					return { text: await browser.snapshot() };
				case "highlight": {
					const count = await browser.page<number>("highlight", text(params.ref), text(params.message) || null);
					return { text: `Highlighted ${text(params.ref)} as step ${count}.` };
				}
				case "clear_highlights":
					await browser.page("clearHighlights");
					return { text: "Highlights cleared." };
				case "hand_over": {
					const message = text(params.message) || t("browser.handOverDefault");
					const seconds = Number(params.timeout_seconds) || 900;
					this.notifyHandOver(browser, message);
					return { text: await browser.waitForUser(message, seconds * 1000) };
				}
				default:
					throw new ActionError(`Unknown browser action: ${action}`);
			}
		});
	}

	private async handle(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
		const reply = (status: number, body: unknown) => {
			response.writeHead(status, { "content-type": "application/json" });
			response.end(JSON.stringify(body));
		};
		const expected = Buffer.from(`Bearer ${this.token}`);
		const given = Buffer.from(request.headers.authorization ?? "");
		if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
			reply(401, { error: "Unauthorized" });
			return;
		}
		const match = /^\/sessions\/([^/]+)\/([a-z_]+)$/.exec(request.url ?? "");
		if (request.method !== "POST" || !match || !THREAD_ID.test(match[1])) {
			reply(404, { error: "Not found" });
			return;
		}
		let params: Record<string, unknown> = {};
		try {
			const chunks: Buffer[] = [];
			let size = 0;
			for await (const chunk of request) {
				size += (chunk as Buffer).length;
				if (size > MAX_BODY_BYTES) throw new ActionError("The request is too large.");
				chunks.push(chunk as Buffer);
			}
			const body = Buffer.concat(chunks).toString("utf8");
			params = body ? (JSON.parse(body) as Record<string, unknown>) : {};
			reply(200, await this.act(match[1].toLowerCase(), match[2], params));
		} catch (error) {
			reply(error instanceof ActionError ? 400 : 500, { error: errorMessage(error) });
		}
	}

	private registerIpc(trusted: (event: IpcMainInvokeEvent) => boolean): void {
		ipcMain.handle("browser:attach", (event, threadId: unknown, rect: unknown) => {
			if (!trusted(event) || typeof threadId !== "string") return null;
			const browser = this.browsers.get(threadId);
			if (!browser) return null;
			for (const other of this.browsers.values()) {
				if (other !== browser && other.visible) {
					other.visible = false;
					other.view.setVisible(false);
				}
			}
			const bounds = rect as Rect | null;
			if (!bounds || !this.window) {
				browser.visible = false;
				browser.view.setVisible(false);
				return browser.state;
			}
			const zoom = this.window.webContents.getZoomFactor();
			browser.view.setBounds({
				x: Math.round(bounds.x * zoom),
				y: Math.round(bounds.y * zoom),
				width: Math.max(1, Math.round(bounds.width * zoom)),
				height: Math.max(1, Math.round(bounds.height * zoom)),
			});
			// Added again to stay on top of anything added since; only then, as
			// moving a view drops the input it is receiving.
			const children = this.window.contentView.children;
			if (children[children.length - 1] !== browser.view) this.window.contentView.addChildView(browser.view);
			browser.view.setVisible(true);
			browser.visible = true;
			browser.pageUrl = this.window.webContents.getURL();
			return browser.state;
		});
		ipcMain.handle("browser:state", (event, threadId: unknown) => {
			if (!trusted(event) || typeof threadId !== "string") return null;
			return this.browsers.get(threadId)?.state ?? null;
		});
		ipcMain.handle("browser:capture", async (event, threadId: unknown) => {
			if (!trusted(event) || typeof threadId !== "string") return null;
			const browser = this.browsers.get(threadId);
			if (!browser) return null;
			return (await browser.capture()).toDataURL();
		});
		ipcMain.handle("browser:command", async (event, threadId: unknown, command: unknown, arg: unknown) => {
			if (!trusted(event) || typeof threadId !== "string") return null;
			const browser = this.browsers.get(threadId);
			if (!browser) return null;
			const contents = browser.view.webContents;
			switch (command as Command) {
				case "back":
					if (contents.navigationHistory.canGoBack()) contents.navigationHistory.goBack();
					break;
				case "forward":
					if (contents.navigationHistory.canGoForward()) contents.navigationHistory.goForward();
					break;
				case "reload":
					contents.reload();
					break;
				case "navigate":
					try {
						void contents.loadURL(normalizeUrl(String(arg ?? ""))).catch(() => undefined);
					} catch (error) {
						return { error: error instanceof UrlError ? error.localized : errorMessage(error) };
					}
					break;
				case "take_over":
					await browser.takeOver();
					break;
				case "give_back":
					await browser.giveBack(typeof arg === "string" ? arg : null);
					break;
				case "close":
					this.close(threadId);
					return null;
			}
			return browser.state;
		});
	}
}

export const browserHost = new BrowserHost();
