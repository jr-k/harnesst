"use client";

import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import { BotmojiStill } from "@/components/ui/botmoji";
import { getTranslator } from "@/i18n/translator";
import { agentImageUrl } from "@/lib/api/resources/agents";
import {
	type BotmojiShape,
	botmojiColor,
	botmojiShape,
	mixColor,
	seededBotmojiShape,
} from "@/lib/botmoji";

export interface AgentIconSource {
	/** Agent id, or any stable seed for an agent not saved yet. */
	id: string;
	name?: string | null;
	emoji?: string | null;
	color?: string | null;
	imageRevision?: string | null;
}

export type AgentIconFormat = "png" | "jpeg";

/** Inside Slack's 512 to 2000 px app icon range, and Telegram's photo size. */
const ICON_SIZE = 1024;

function botmojiSvg(shape: BotmojiShape, color: string, seed: string): string {
	const container = document.createElement("div");
	const root = createRoot(container);
	flushSync(() => {
		root.render(
			<BotmojiStill shape={shape} color={color} seed={seed} size={ICON_SIZE} />,
		);
	});
	const svg = container.querySelector("svg");
	const markup = svg ? new XMLSerializer().serializeToString(svg) : "";
	root.unmount();
	return markup;
}

function loadImage(src: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const image = new Image();
		image.onload = () => {
			resolve(image);
		};
		image.onerror = () => {
			reject(new Error(getTranslator("lib.agentIcon")("drawFailed")));
		};
		image.src = src;
	});
}

/** The agent's avatar as a square, opaque icon file. */
export async function renderAgentIcon(
	agent: AgentIconSource,
	format: AgentIconFormat = "png",
): Promise<Blob> {
	const canvas = document.createElement("canvas");
	canvas.width = ICON_SIZE;
	canvas.height = ICON_SIZE;
	const context = canvas.getContext("2d");
	if (!context) throw new Error(getTranslator("lib.agentIcon")("drawFailed"));

	const seed = agent.id;
	const color = botmojiColor(agent.color, seed);
	const shape = agent.emoji
		? botmojiShape(agent.emoji)
		: seededBotmojiShape(seed);

	if (agent.imageRevision) {
		const image = await loadImage(agentImageUrl(agent.id, agent.imageRevision));
		context.drawImage(image, 0, 0, ICON_SIZE, ICON_SIZE);
	} else {
		context.fillStyle = mixColor(color, "#FFFFFF", 0.8);
		context.fillRect(0, 0, ICON_SIZE, ICON_SIZE);
		if (shape) {
			const svg = botmojiSvg(shape, color, seed);
			const image = await loadImage(
				`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
			);
			const inset = ICON_SIZE * 0.08;
			context.drawImage(
				image,
				inset,
				inset,
				ICON_SIZE - inset * 2,
				ICON_SIZE - inset * 2,
			);
		} else if (agent.emoji) {
			context.font = `${ICON_SIZE * 0.6}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
			context.textAlign = "center";
			context.textBaseline = "middle";
			context.fillText(agent.emoji, ICON_SIZE / 2, ICON_SIZE * 0.54);
		}
	}

	return new Promise((resolve, reject) => {
		canvas.toBlob(
			(blob) => {
				if (blob) resolve(blob);
				else reject(new Error(getTranslator("lib.agentIcon")("drawFailed")));
			},
			`image/${format}`,
			0.92,
		);
	});
}

function iconFileName(agent: AgentIconSource, format: AgentIconFormat): string {
	const slug =
		(agent.name ?? "")
			.normalize("NFKD")
			.replace(/[^\w\s-]/g, "")
			.trim()
			.toLowerCase()
			.replace(/[\s_]+/g, "-") || "agent";
	return `${slug}-icon.${format === "jpeg" ? "jpg" : "png"}`;
}

export async function downloadAgentIcon(
	agent: AgentIconSource,
	format: AgentIconFormat = "png",
): Promise<void> {
	const url = URL.createObjectURL(await renderAgentIcon(agent, format));
	const link = document.createElement("a");
	link.href = url;
	link.download = iconFileName(agent, format);
	link.click();
	window.setTimeout(() => {
		URL.revokeObjectURL(url);
	}, 1000);
}

export async function agentIconFile(
	agent: AgentIconSource,
	format: AgentIconFormat,
): Promise<File> {
	return new File(
		[await renderAgentIcon(agent, format)],
		iconFileName(agent, format),
		{ type: `image/${format}` },
	);
}
