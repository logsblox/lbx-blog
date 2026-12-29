export interface Endpoint {
  url: string;
  tlsFingerprint?: string;
}

export function parseEndpoint(rawUrl: string, rawFingerprint = ""): Endpoint {
  const url = URL.parse(rawUrl.trim());
  if (!url || (url.protocol !== "ws:" && url.protocol !== "wss:")) {
    throw new Error("The Gateway URL must start with ws:// or wss://.");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error("Remove credentials, query parameters, and fragments from the Gateway URL.");
  }
  if (url.protocol === "ws:" && !isLoopback(url.hostname)) {
    throw new Error("Remote Gateways need wss://, or an SSH tunnel to ws://127.0.0.1. Plain ws:// is only allowed for this computer.");
  }
  const tlsFingerprint = rawFingerprint.trim().replace(/^sha-?256:/i, "").replaceAll(":", "").toLowerCase();
  if (!tlsFingerprint) return { url: url.href };
  if (url.protocol !== "wss:") {
    throw new Error("A TLS fingerprint can only be used with a wss:// Gateway URL.");
  }
  if (!/^[0-9a-f]{64}$/.test(tlsFingerprint)) {
    throw new Error("The TLS fingerprint must be a SHA-256 fingerprint.");
  }
  return { url: url.href, tlsFingerprint };
}

function isLoopback(hostname: string): boolean {
  return hostname === "localhost" || hostname === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(hostname);
}
