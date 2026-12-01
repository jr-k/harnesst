#!/usr/bin/env node
// Builds the update feed from every platform's electron-builder output.
//
//   node tools/merge-update-feeds.mjs <artifacts-dir> <out-dir> <download-base-url>
//
// Each build job leaves its latest*.yml in its own subdirectory of
// <artifacts-dir>. Jobs that share a feed file (macOS arm64 and x64 both
// write latest-mac.yml) are merged into one, and every file URL becomes
// absolute under <download-base-url>, where the installers are published.

import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";

const [artifactsDir, outDir, baseUrl] = process.argv.slice(2);
if (!artifactsDir || !outDir || !baseUrl) {
	console.error("usage: merge-update-feeds.mjs <artifacts-dir> <out-dir> <download-base-url>");
	process.exit(1);
}

const feeds = new Map();
for (const job of fs.readdirSync(artifactsDir)) {
	const jobDir = path.join(artifactsDir, job);
	if (!fs.statSync(jobDir).isDirectory()) continue;
	for (const name of fs.readdirSync(jobDir)) {
		if (!/^latest.*\.yml$/.test(name)) continue;
		const info = yaml.load(fs.readFileSync(path.join(jobDir, name), "utf8"));
		const files = info.files.map((file) => ({
			...file,
			url: new URL(encodeURIComponent(file.url), `${baseUrl.replace(/\/$/, "")}/`).href,
		}));
		const merged = feeds.get(name);
		if (!merged) {
			feeds.set(name, { ...info, files, path: files[0].url });
			continue;
		}
		if (merged.version !== info.version) {
			throw new Error(`${name}: version ${info.version} differs from ${merged.version}`);
		}
		const known = new Set(merged.files.map((file) => file.url));
		merged.files.push(...files.filter((file) => !known.has(file.url)));
	}
}

if (feeds.size === 0) throw new Error(`No latest*.yml found under ${artifactsDir}`);
fs.mkdirSync(outDir, { recursive: true });
for (const [name, info] of feeds) {
	fs.writeFileSync(path.join(outDir, name), yaml.dump(info, { lineWidth: -1 }));
	console.log(`${name}: ${info.files.map((file) => path.basename(new URL(file.url).pathname)).join(", ")}`);
}
