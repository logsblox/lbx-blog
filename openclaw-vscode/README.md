# OpenClaw Gateway Chat

VS Code sidebar chat for an OpenClaw Gateway. The extension uses the documented Gateway WebSocket protocol through `@openclaw/gateway-client` and `@openclaw/gateway-protocol` `2026.8.1`, the versions named by the current [Gateway client guide](https://docs.openclaw.ai/gateway/clients). Those packages speak wire protocol 4.

This folder is separate from the static blog at the repository root.

## What it does

- Connects to a Gateway URL from **OpenClaw: Connect to Gateway** or the OpenClaw sidebar.
- Lists sessions, loads the selected conversation, sends a message, and shows the agent reply and connection status.
- Reconnects after a dropped socket, reloads history, and retries an unconfirmed send with the same message id so the Gateway does not run it twice.
- Attaches the active editor or the current selection only when you ask. The sidebar shows the exact text that will be sent.
- Does not apply file edits, run shell commands, or open a terminal.

## Requirements

- VS Code 1.105 or later. That release includes the Node.js version required by the Gateway client packages.
- An OpenClaw Gateway that accepts protocol 4. This extension was checked against Gateway `2026.12.22`.
- Node.js 22.19 or later to build the extension.

## Local Gateway

Keep the Gateway on loopback. The default URL is `ws://127.0.0.1:18789`.

1. Start the Gateway on the same computer.
2. Open this folder in VS Code and run `npm install` and `npm run build`.
3. Press F5, or use **Run OpenClaw extension**.
4. Open the OpenClaw view and choose **Connect**.
5. If the Gateway asks for its shared token or password, enter it in the VS Code prompt. The value is used for pairing and is not written to settings, the workspace, or the sidebar.
6. On the Gateway host, review the request and approve it:

```sh
openclaw devices list
openclaw devices approve <requestId>
```

7. In VS Code, connect again. Later connections use the saved device token.

A Gateway on the same computer may approve a local device automatically. A connection that arrives through a forwarded header is treated as remote and still needs approval.

## Remote Gateway

Do not publish the Gateway port on the public internet.

Preferred options:

- SSH tunnel, then connect to the local end of the tunnel:

```sh
ssh -N -L 18789:127.0.0.1:18789 user@gateway-host
```

Set **OpenClaw: Gateway Url** to `ws://127.0.0.1:18789`.

- `wss://` to a Gateway that already has TLS, or that is reached through a private HTTPS endpoint you control.

Plain `ws://` is accepted only for `localhost`, `127.0.0.0/8`, and `::1`. Any other host must use `wss://`.

For a `wss://` Gateway with a private certificate, set **OpenClaw: Tls Fingerprint** to the certificate's SHA-256 fingerprint. Leave it empty when the certificate is already trusted by the system.

## Pairing and scopes

The extension creates an Ed25519 device identity and stores it, with any device token the Gateway issues, in VS Code SecretStorage. It requests the `operator` role with:

| Scope | Why |
| --- | --- |
| `operator.read` | List sessions, subscribe to updates, and load `chat.history`. |
| `operator.write` | Send messages with `chat.send`. |

It does not request `operator.admin`, `operator.approvals`, `operator.pairing`, or `operator.questions`. The narrower session scopes are not enough: on Gateway `2026.12.22`, `sessions.list`, `chat.history`, and `chat.send` still require `operator.read` and `operator.write`, and a session-scoped device was refused because it had no verified user profile.

The shared Gateway token or password is never stored. After pairing, the extension reconnects with the device token only.

**OpenClaw: Forget Device Credentials** deletes the identity and tokens from SecretStorage. Remove the device on the Gateway separately if you want to revoke it:

```sh
openclaw devices remove <deviceId>
```

## Editor context

**Attach selection** and **Attach file** read only the active editor, and only when you run the command. The sidebar shows the path and the full text. Nothing from the workspace is sent until you press **Send**. The extension does not scan or upload other files.

## Limitations

- One Gateway connection at a time.
- History shows the latest page. Older messages are noted and not loaded.
- Tool calls, approvals, and interactive questions are not shown. If the agent needs an approval, answer it in another OpenClaw client.
- The agent can run tools on the Gateway under the paired device's scopes. This extension does not add a second approval step for those tools.
- Replies are shown as plain text.
- The extension does not change Gateway configuration and does not install anything on the Gateway host.

## Develop

```sh
cd openclaw-vscode
npm install
npm test
```

`npm test` builds the extension and runs the unit tests. The Gateway integration test runs only when `OPENCLAW_TEST_GATEWAY_URL`, `OPENCLAW_TEST_GATEWAY_TOKEN`, and `OPENCLAW_TEST_BIN` are set.

To try the UI, open `openclaw-vscode` in VS Code and start **Run OpenClaw extension**.
