import { createHash, createPublicKey, generateKeyPairSync, sign } from "node:crypto";

export interface SecretStore {
  get(key: string): string | undefined | PromiseLike<string | undefined>;
  store(key: string, value: string): void | PromiseLike<void>;
  delete(key: string): void | PromiseLike<void>;
}

export interface DeviceIdentity {
  deviceId: string;
  privateKeyPem: string;
  publicKeyPem: string;
}

export interface DeviceToken {
  token: string;
  scopes: string[];
}

interface StoredCredentials {
  identity: DeviceIdentity;
  tokens: Record<string, DeviceToken>;
}

export const CREDENTIALS_KEY = "openclaw.deviceCredentials";

export class CredentialStore {
  #queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly secrets: SecretStore) {}

  identity(): Promise<DeviceIdentity> {
    return this.#exclusive(async () => {
      const stored = await this.#read();
      if (stored) return stored.identity;
      const identity = createIdentity();
      await this.#write({ identity, tokens: {} });
      return identity;
    });
  }

  token(gatewayUrl: string): Promise<DeviceToken | undefined> {
    return this.#exclusive(async () => (await this.#read())?.tokens[gatewayUrl]);
  }

  saveToken(gatewayUrl: string, deviceId: string, token: DeviceToken): Promise<void> {
    return this.#exclusive(async () => {
      const stored = await this.#read();
      if (stored?.identity.deviceId !== deviceId) {
        throw new Error("The device identity changed while connecting.");
      }
      await this.#write({ ...stored, tokens: { ...stored.tokens, [gatewayUrl]: token } });
    });
  }

  clearToken(gatewayUrl: string, expectedToken: string): Promise<void> {
    return this.#exclusive(async () => {
      const stored = await this.#read();
      if (stored?.tokens[gatewayUrl]?.token !== expectedToken) return;
      const { [gatewayUrl]: _removed, ...tokens } = stored.tokens;
      await this.#write({ ...stored, tokens });
    });
  }

  forget(): Promise<string | undefined> {
    return this.#exclusive(async () => {
      const stored = await this.#read();
      await this.secrets.delete(CREDENTIALS_KEY);
      return stored?.identity.deviceId;
    });
  }

  async #read(): Promise<StoredCredentials | undefined> {
    const raw = await this.secrets.get(CREDENTIALS_KEY);
    if (!raw) return undefined;
    try {
      const value = JSON.parse(raw) as StoredCredentials;
      const { deviceId, publicKeyPem, privateKeyPem } = value.identity;
      if (!privateKeyPem || deviceIdFor(publicKeyPem) !== deviceId) return undefined;
      return { identity: value.identity, tokens: value.tokens ?? {} };
    } catch {
      return undefined;
    }
  }

  async #write(value: StoredCredentials): Promise<void> {
    await this.secrets.store(CREDENTIALS_KEY, JSON.stringify(value));
  }

  #exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(operation);
    this.#queue = result.catch(() => undefined);
    return result;
  }
}

export function signDevicePayload(privateKeyPem: string, payload: string): string {
  return sign(null, Buffer.from(payload, "utf8"), privateKeyPem).toString("base64url");
}

export function rawPublicKey(publicKeyPem: string): string {
  return rawPublicKeyBytes(publicKeyPem).toString("base64url");
}

function createIdentity(): DeviceIdentity {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const publicKeyPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  return { deviceId: deviceIdFor(publicKeyPem), publicKeyPem, privateKeyPem };
}

function deviceIdFor(publicKeyPem: string): string {
  return createHash("sha256").update(rawPublicKeyBytes(publicKeyPem)).digest("hex");
}

function rawPublicKeyBytes(publicKeyPem: string): Buffer {
  return createPublicKey(publicKeyPem).export({ type: "spki", format: "der" }).subarray(-32);
}
