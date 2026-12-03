#!/usr/bin/env node
// Lays out desktop/build/runtime for the current platform: a relocatable
// CPython with the backend's dependencies, the backend sources, PostgreSQL
// binaries and the Next.js standalone server built in desktop mode.
//
//   node tools/prepare-runtime.mjs              everything
//   node tools/prepare-runtime.mjs web backend  only these parts
//
// Parts: python (interpreter + dependencies), backend, postgres, web.

import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const POSTGRES_VERSION = "17.12.0";
const PYTHON_VERSION = "3.14";
const WEB_DIST_DIR = ".next-desktop";

const POSTGRES_TARGETS = {
	"darwin-arm64": "aarch64-apple-darwin",
	"darwin-x64": "x86_64-apple-darwin",
	"linux-arm64": "aarch64-unknown-linux-gnu",
	"linux-x64": "x86_64-unknown-linux-gnu",
	"win32-arm64": "aarch64-pc-windows-msvc",
	"win32-x64": "x86_64-pc-windows-msvc",
};

const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoDir = path.resolve(desktopDir, "..");
const backendSrc = path.join(repoDir, "backend");
const webSrc = path.join(repoDir, "web");
const cacheDir = path.join(desktopDir, "build", "cache");
const runtimeDir = path.join(desktopDir, "build", "runtime");
const manifestFile = path.join(runtimeDir, "manifest.json");
const isWindows = process.platform === "win32";

const requested = new Set(process.argv.slice(2));
const wants = (part) => requested.size === 0 || requested.has(part);

function sh(command, args, options = {}) {
	console.log(`$ ${command} ${args.join(" ")}`);
	execFileSync(command, args, { stdio: "inherit", ...options });
}

function capture(command, args, options = {}) {
	return execFileSync(command, args, { encoding: "utf8", ...options }).trim();
}

function relative(file) {
	return path.relative(runtimeDir, file).split(path.sep).join("/");
}

function readManifest() {
	try {
		return JSON.parse(fs.readFileSync(manifestFile, "utf8"));
	} catch {
		return {};
	}
}

function reset(dir) {
	fs.rmSync(dir, { recursive: true, force: true });
	fs.mkdirSync(dir, { recursive: true });
}

function pythonExecutable() {
	return isWindows
		? path.join(runtimeDir, "python", "python.exe")
		: path.join(runtimeDir, "python", "bin", "python3");
}

// Timestamp-checked bytecode goes stale as soon as a copy or the packager
// touches file times, and the app never writes bytecode (it may live on a
// read-only volume), so every launch would recompile thousands of modules in
// memory. Unchecked hashes stay valid. Outside `strict`, failures are ignored
// like pip does: some packages ship templates that are not valid Python.
function compileBytecode(dir, { strict = false } = {}) {
	sh(pythonExecutable(), [
		"-c",
		[
			"import compileall, py_compile, sys",
			"ok = compileall.compile_dir(sys.argv[1], quiet=1 if sys.argv[2] == '1' else 2, force=True,",
			"    workers=0, invalidation_mode=py_compile.PycInvalidationMode.UNCHECKED_HASH)",
			"sys.exit(0 if ok or sys.argv[2] != '1' else 1)",
		].join("\n"),
		dir,
		strict ? "1" : "0",
	]);
}

function preparePython() {
	const installDir = path.join(cacheDir, "python");
	const env = { ...process.env, UV_PYTHON_INSTALL_DIR: installDir };
	sh("uv", ["python", "install", PYTHON_VERSION], { env });
	const found = capture("uv", ["python", "find", PYTHON_VERSION, "--managed-python"], { env });
	if (!path.resolve(found).startsWith(path.resolve(installDir))) {
		throw new Error(`uv resolved a Python outside ${installDir}: ${found}`);
	}
	// uv links each minor version to its latest patch install; copy the target.
	const linked = isWindows ? path.dirname(found) : path.dirname(path.dirname(found));
	const root = fs.realpathSync(linked);
	const target = path.join(runtimeDir, "python");
	reset(target);
	fs.cpSync(root, target, { recursive: true, verbatimSymlinks: true });

	// The standard library's test suite and GUI toolkits are never imported.
	const stdlib = isWindows
		? path.join(target, "Lib")
		: path.join(target, "lib", `python${PYTHON_VERSION}`);
	for (const name of ["test", "idlelib", "tkinter", "turtledemo", "ensurepip"]) {
		fs.rmSync(path.join(stdlib, name), { recursive: true, force: true });
	}
	const sitePackages = path.join(stdlib, "site-packages");
	for (const name of fs.readdirSync(sitePackages)) {
		if (/^pip(-.*\.dist-info)?$/.test(name)) fs.rmSync(path.join(sitePackages, name), { recursive: true });
	}

	const requirements = path.join(cacheDir, "requirements.txt");
	sh(
		"uv",
		[
			"export",
			"--frozen",
			"--no-dev",
			"--extra",
			"desktop",
			"--no-hashes",
			"--no-emit-project",
			"--no-header",
			"--output-file",
			requirements,
		],
		{ cwd: backendSrc },
	);
	sh("uv", [
		"pip",
		"install",
		"--python",
		pythonExecutable(),
		"--break-system-packages",
		"--link-mode",
		"copy",
		"-r",
		requirements,
	]);
	compileBytecode(stdlib);
	// Console-script launchers: the backend runs as `python -m`, and on
	// Windows each .exe here would cost one code signature per build.
	if (isWindows) fs.rmSync(path.join(target, "Scripts"), { recursive: true, force: true });
	const certifi = capture(pythonExecutable(), ["-c", "import certifi; print(certifi.where())"]);
	return { python: relative(pythonExecutable()), certifi: relative(certifi) };
}

function prepareBackend() {
	const target = path.join(runtimeDir, "backend");
	reset(target);
	for (const entry of ["app", "skillkit", "alembic", "alembic.ini", "pyproject.toml"]) {
		fs.cpSync(path.join(backendSrc, entry), path.join(target, entry), {
			recursive: true,
			filter: (source) => path.basename(source) !== "__pycache__",
		});
	}
	compileBytecode(target, { strict: true });
	return { backend: relative(target) };
}

async function download(url, file) {
	if (fs.existsSync(file)) return;
	console.log(`Downloading ${url}`);
	const response = await fetch(url);
	if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(`${file}.part`, Buffer.from(await response.arrayBuffer()));
	fs.renameSync(`${file}.part`, file);
}

async function preparePostgres() {
	const target = POSTGRES_TARGETS[`${process.platform}-${process.arch}`];
	if (!target) throw new Error(`No PostgreSQL build for ${process.platform}-${process.arch}`);
	const name = `postgresql-${POSTGRES_VERSION}-${target}`;
	const base = `https://github.com/theseus-rs/postgresql-binaries/releases/download/${POSTGRES_VERSION}`;
	const archive = path.join(cacheDir, `${name}.tar.gz`);
	await download(`${base}/${name}.tar.gz`, archive);
	await download(`${base}/${name}.tar.gz.sha256`, `${archive}.sha256`);

	const expected = fs.readFileSync(`${archive}.sha256`, "utf8").trim().split(/\s+/)[0].toLowerCase();
	const actual = crypto.createHash("sha256").update(fs.readFileSync(archive)).digest("hex");
	if (actual !== expected) {
		fs.rmSync(archive);
		throw new Error(`Checksum mismatch for ${name}.tar.gz`);
	}

	const extractDir = path.join(cacheDir, "postgres-extract");
	reset(extractDir);
	// Git for Windows puts a GNU tar first in PATH, which reads "C:" as a host.
	const tar = isWindows ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
	sh(tar, ["-xzf", archive, "-C", extractDir]);
	const root = fs.existsSync(path.join(extractDir, name)) ? path.join(extractDir, name) : extractDir;

	const out = path.join(runtimeDir, "postgres");
	reset(out);
	for (const dir of ["bin", "lib", "share"]) {
		fs.cpSync(path.join(root, dir), path.join(out, dir), { recursive: true, verbatimSymlinks: true });
	}
	fs.rmSync(path.join(out, "share", "doc"), { recursive: true, force: true });
	// JIT (LLVM is most of the archive; the server runs with jit=off),
	// PL/Python and everything only extension builds need.
	const unused = /^(libLLVM|llvmjit|libpython|python3|Python$|bitcode$|pgxs$|pkgconfig$)|plpython|\.a$|\.lib$/;
	for (const name of fs.readdirSync(path.join(out, "lib"))) {
		if (unused.test(name)) fs.rmSync(path.join(out, "lib", name), { recursive: true, force: true });
	}
	return { postgresBin: relative(path.join(out, "bin")), postgresVersion: POSTGRES_VERSION };
}

function prepareWeb() {
	sh(isWindows ? "npx.cmd" : "npx", ["next", "build"], {
		cwd: webSrc,
		shell: isWindows,
		env: {
			...process.env,
			NEXT_PUBLIC_HARNESST_DESKTOP: "1",
			NEXT_DIST_DIR: WEB_DIST_DIR,
			NEXT_TELEMETRY_DISABLED: "1",
		},
	});
	const dist = path.join(webSrc, WEB_DIST_DIR);
	const target = path.join(runtimeDir, "web");
	reset(target);
	fs.cpSync(path.join(dist, "standalone"), target, { recursive: true, verbatimSymlinks: true });

	// The server sits at the root of the output, or under the project's folder
	// name when Next traces from a parent directory.
	const server = [path.join(target, "server.js"), path.join(target, "web", "server.js")].find((file) =>
		fs.existsSync(file),
	);
	if (!server) throw new Error("server.js not found in the Next.js standalone output");
	const serverDir = path.dirname(server);
	fs.cpSync(path.join(dist, "static"), path.join(serverDir, WEB_DIST_DIR, "static"), { recursive: true });
	fs.cpSync(path.join(webSrc, "public"), path.join(serverDir, "public"), { recursive: true });
	for (const file of fs.readdirSync(serverDir)) {
		if (file.startsWith(".env")) fs.rmSync(path.join(serverDir, file));
	}
	return { webServer: relative(server) };
}

async function main() {
	fs.mkdirSync(cacheDir, { recursive: true });
	fs.mkdirSync(runtimeDir, { recursive: true });
	let manifest = readManifest();
	if (wants("python")) manifest = { ...manifest, ...preparePython() };
	if (wants("backend")) manifest = { ...manifest, ...prepareBackend() };
	if (wants("postgres")) manifest = { ...manifest, ...(await preparePostgres()) };
	if (wants("web")) manifest = { ...manifest, ...prepareWeb() };
	fs.writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
	console.log(`Runtime ready in ${runtimeDir}`);
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
