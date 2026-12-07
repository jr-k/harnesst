import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { safeStorage } from "electron";
import { dataDir } from "./paths";

/**
 * Generated once per installation. The encryption salt in particular must
 * never change: it derives the key of every credential stored in the database
 * (MCP API keys, OAuth client secrets), so losing it makes them unreadable.
 */
export interface LocalSecrets {
	jwtSecret: string;
	encryptionSalt: string;
	databasePassword: string;
}

interface SecretsFile {
	version: 1;
	/** Encrypted with the OS keychain (Keychain, DPAPI, libsecret) when available. */
	protected: boolean;
	data: string;
}

const secretsFile = path.join(dataDir, "secrets.json");

export function token(): string {
	return crypto.randomBytes(32).toString("base64url");
}

/** Write `value` as JSON to `file`, encrypted with the OS keychain when available. */
export async function writeSealed(file: string, value: unknown): Promise<void> {
	const json = JSON.stringify(value);
	const isProtected = await safeStorage.isAsyncEncryptionAvailable();
	const data = isProtected ? await safeStorage.encryptStringAsync(json) : Buffer.from(json, "utf8");
	const sealed: SecretsFile = { version: 1, protected: isProtected, data: data.toString("base64") };
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, JSON.stringify(sealed), { mode: 0o600 });
}

/** What `writeSealed` wrote, or null when there is no such file. */
export async function readSealed<T>(file: string): Promise<T | null> {
	if (!fs.existsSync(file)) return null;
	const sealed = JSON.parse(fs.readFileSync(file, "utf8")) as SecretsFile;
	const raw = Buffer.from(sealed.data, "base64");
	if (!sealed.protected) return JSON.parse(raw.toString("utf8")) as T;
	if (!(await safeStorage.isAsyncEncryptionAvailable())) {
		throw new Error(
			"The system keychain is unavailable, so Harnesst cannot read its encryption keys. Unlock or restore the keychain, then restart Harnesst.",
		);
	}
	const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(raw);
	const value = JSON.parse(result) as T;
	if (shouldReEncrypt) await writeSealed(file, value);
	return value;
}

export async function loadSecrets(): Promise<LocalSecrets> {
	const saved = await readSealed<LocalSecrets>(secretsFile);
	if (saved) return saved;
	const secrets: LocalSecrets = {
		jwtSecret: token(),
		encryptionSalt: token(),
		databasePassword: token(),
	};
	await writeSealed(secretsFile, secrets);
	return secrets;
}

/** Proves to the backend that a session request comes from this shell. New at each launch. */
export function newBootstrapToken(): string {
	return token();
}
