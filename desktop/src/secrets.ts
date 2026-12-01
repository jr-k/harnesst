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

function token(): string {
	return crypto.randomBytes(32).toString("base64url");
}

async function save(secrets: LocalSecrets): Promise<void> {
	const json = JSON.stringify(secrets);
	const isProtected = await safeStorage.isAsyncEncryptionAvailable();
	const data = isProtected ? await safeStorage.encryptStringAsync(json) : Buffer.from(json, "utf8");
	const file: SecretsFile = { version: 1, protected: isProtected, data: data.toString("base64") };
	fs.mkdirSync(dataDir, { recursive: true });
	fs.writeFileSync(secretsFile, JSON.stringify(file), { mode: 0o600 });
}

export async function loadSecrets(): Promise<LocalSecrets> {
	if (!fs.existsSync(secretsFile)) {
		const secrets: LocalSecrets = {
			jwtSecret: token(),
			encryptionSalt: token(),
			databasePassword: token(),
		};
		await save(secrets);
		return secrets;
	}
	const file = JSON.parse(fs.readFileSync(secretsFile, "utf8")) as SecretsFile;
	const raw = Buffer.from(file.data, "base64");
	if (!file.protected) return JSON.parse(raw.toString("utf8")) as LocalSecrets;
	if (!(await safeStorage.isAsyncEncryptionAvailable())) {
		throw new Error(
			"The system keychain is unavailable, so Harnesst cannot read its encryption keys. Unlock or restore the keychain, then restart Harnesst.",
		);
	}
	const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(raw);
	const secrets = JSON.parse(result) as LocalSecrets;
	if (shouldReEncrypt) await save(secrets);
	return secrets;
}

/** Proves to the backend that a session request comes from this shell. New at each launch. */
export function newBootstrapToken(): string {
	return token();
}
