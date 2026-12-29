import { randomBytes, randomUUID } from "node:crypto";
import * as vscode from "vscode";
import { ChatController } from "./chat.js";
import { composeMessage, formatContext } from "./context.js";
import type { CredentialStore } from "./credentials.js";
import { parseEndpoint } from "./endpoint.js";
import { GatewayConnection, type SharedSecret } from "./gateway.js";
import { type Attachment, type HostMessage, type ViewState, readViewMessage } from "./messages.js";
import { errorText } from "./values.js";

export class ChatViewProvider implements vscode.WebviewViewProvider, vscode.Disposable {
  readonly #credentials: CredentialStore;
  readonly #connection: GatewayConnection;
  readonly #chat: ChatController;
  #view?: vscode.WebviewView;
  #attachments: Attachment[] = [];
  #gatewayUrl = "";

  constructor(
    private readonly context: vscode.ExtensionContext,
    credentials: CredentialStore,
  ) {
    this.#credentials = credentials;
    this.#chat = new ChatController(
      (method, params) => this.#connection.request(method, params),
      () => this.#publish(),
    );
    this.#connection = new GatewayConnection({
      credentials,
      clientVersion: String(context.extension.packageJSON.version ?? "0.0.0"),
      endpoint: () => this.#endpoint(),
      onStatus: (status) => {
        if (status.state === "disconnected" || status.state === "error") this.#chat.reset();
        this.#publish();
      },
      onReady: (hello) => {
        this.#chat.start(hello).catch((error: unknown) => {
          void vscode.window.showErrorMessage(errorText(error));
        });
      },
      onEvent: (event, payload) => this.#chat.handleEvent(event, payload),
    });
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.#view = view;
    view.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview")],
    };
    view.webview.html = this.#html(view.webview);
    view.webview.onDidReceiveMessage((message: unknown) => {
      void this.#handle(message);
    });
    view.onDidDispose(() => {
      if (this.#view === view) this.#view = undefined;
    });
    this.#publish();
  }

  async connect(secret?: SharedSecret): Promise<void> {
    try {
      this.#endpoint();
    } catch (error) {
      void vscode.window.showErrorMessage(errorText(error));
      return;
    }
    await this.#connection.connect(secret);
  }

  disconnect(): void {
    this.#connection.disconnect();
  }

  async enterSecret(): Promise<void> {
    const status = this.#connection.status;
    const kind = status.state === "credentials" ? status.kind : "token";
    const value = await vscode.window.showInputBox({
      title: kind === "password" ? "Gateway password" : "Gateway token",
      prompt: "Used once to pair this device. It is not saved in settings or the workspace.",
      password: true,
      ignoreFocusOut: true,
    });
    if (!value) return;
    await this.connect({ kind, value });
  }

  async attach(kind: "file" | "selection"): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      void vscode.window.showInformationMessage("Open a file before attaching editor context.");
      return;
    }
    const selection = editor.selection;
    if (kind === "selection" && selection.isEmpty) {
      void vscode.window.showInformationMessage("Select some text before attaching a selection.");
      return;
    }
    try {
      const source = {
        path: vscode.workspace.asRelativePath(editor.document.uri, false),
        languageId: editor.document.languageId,
        text: kind === "selection" ? editor.document.getText(selection) : editor.document.getText(),
        lines:
          kind === "selection"
            ? { start: selection.start.line + 1, end: selection.end.line + 1 }
            : undefined,
      };
      const formatted = formatContext(source);
      this.#attachments = [
        ...this.#attachments.filter((attachment) => attachment.label !== formatted.label),
        { id: randomUUID(), label: formatted.label, block: formatted.block },
      ];
      this.#publish();
      await vscode.commands.executeCommand("openclaw.chat.focus");
    } catch (error) {
      void vscode.window.showErrorMessage(errorText(error));
    }
  }

  async forgetDevice(): Promise<void> {
    const choice = await vscode.window.showWarningMessage(
      "Forget this editor's OpenClaw device identity and saved Gateway tokens? The Gateway keeps its own pairing record until you remove the device there.",
      { modal: true },
      "Forget",
    );
    if (choice !== "Forget") return;
    this.#connection.disconnect();
    const deviceId = await this.#credentials.forget();
    const detail = deviceId
      ? ` Device id ${deviceId}. On the Gateway host, run openclaw devices remove ${deviceId} if you want to revoke it.`
      : "";
    void vscode.window.showInformationMessage(`OpenClaw device credentials were removed from VS Code.${detail}`);
  }

  dispose(): void {
    this.#connection.disconnect();
  }

  async #handle(raw: unknown): Promise<void> {
    const message = readViewMessage(raw);
    if (!message) return;
    try {
      switch (message.type) {
        case "ready":
          this.#publish();
          return;
        case "connect":
          await this.connect();
          return;
        case "disconnect":
          this.disconnect();
          return;
        case "enterSecret":
          await this.enterSecret();
          return;
        case "copyApproval":
          if (this.#connection.status.state === "pairing") {
            await vscode.env.clipboard.writeText(`openclaw devices approve ${this.#connection.status.requestId}`);
            void vscode.window.showInformationMessage("Approval command copied.");
          }
          return;
        case "openSettings":
          await vscode.commands.executeCommand("workbench.action.openSettings", "openclaw.gatewayUrl");
          return;
        case "attachFile":
          await this.attach("file");
          return;
        case "attachSelection":
          await this.attach("selection");
          return;
        case "removeAttachment":
          this.#attachments = this.#attachments.filter((attachment) => attachment.id !== message.id);
          this.#publish();
          return;
        case "select":
          await this.#chat.select(message.id);
          return;
        case "send":
          await this.#send(message.text);
          return;
        case "retry":
          await this.#chat.retry(message.id);
          return;
        case "discard":
          this.#chat.discard(message.id);
          return;
      }
    } catch (error) {
      void vscode.window.showErrorMessage(errorText(error));
    }
  }

  async #send(text: string): Promise<void> {
    const message = composeMessage(
      text,
      this.#attachments.map((attachment) => attachment.block),
    );
    if (!message) return;
    await this.#chat.send(message);
    this.#attachments = [];
    this.#post({ type: "sent" });
    this.#publish();
  }

  #endpoint() {
    const config = vscode.workspace.getConfiguration("openclaw");
    const endpoint = parseEndpoint(config.get("gatewayUrl", ""), config.get("tlsFingerprint", ""));
    this.#gatewayUrl = endpoint.url;
    return endpoint;
  }

  #publish(): void {
    const transcript = this.#chat.transcript;
    const state: ViewState = {
      status: this.#connection.status,
      gatewayUrl: this.#currentUrl(),
      sessions: this.#chat.sessions.map(({ id, label }) => ({ id, label })),
      selectedId: this.#chat.selected?.id,
      loading: this.#chat.loading,
      hasOlder: transcript?.hasOlder === true,
      rows: transcript?.rows() ?? [],
      attachments: this.#attachments,
    };
    this.#post({ type: "state", state });
  }

  #currentUrl(): string {
    if (this.#gatewayUrl) return this.#gatewayUrl;
    return vscode.workspace.getConfiguration("openclaw").get("gatewayUrl", "ws://127.0.0.1:18789");
  }

  #post(message: HostMessage): void {
    void this.#view?.webview.postMessage(message);
  }

  #html(webview: vscode.Webview): string {
    const nonce = randomBytes(16).toString("base64");
    const script = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview", "main.js"));
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style nonce="${nonce}">
    :root { color-scheme: light dark; }
    body { margin: 0; padding: 8px; color: var(--vscode-foreground); background: var(--vscode-sideBar-background); font: var(--vscode-font-size) var(--vscode-font-family); }
    button, select, textarea { font: inherit; color: inherit; }
    button { background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: 0; padding: 4px 8px; cursor: pointer; }
    button.secondary { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
    button:disabled { opacity: 0.5; cursor: default; }
    .row { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; margin-bottom: 8px; }
    .status { flex: 1; min-width: 8rem; }
    .muted { color: var(--vscode-descriptionForeground); }
    select, textarea { width: 100%; box-sizing: border-box; background: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border, transparent); }
    textarea { min-height: 4.5rem; resize: vertical; padding: 6px; }
    #messages { display: flex; flex-direction: column; gap: 8px; margin: 8px 0; max-height: calc(100vh - 16rem); overflow: auto; }
    .bubble { white-space: pre-wrap; overflow-wrap: anywhere; padding: 6px 8px; border-radius: 4px; background: var(--vscode-editor-background); }
    .bubble.user { background: var(--vscode-textBlockQuote-background); }
    .bubble.notice { color: var(--vscode-errorForeground); }
    .meta { font-size: 0.85em; color: var(--vscode-descriptionForeground); margin-top: 4px; }
    .attachment { border: 1px solid var(--vscode-panel-border); padding: 6px; margin-bottom: 6px; }
    .attachment pre { white-space: pre-wrap; max-height: 8rem; overflow: auto; margin: 6px 0 0; }
    .hidden { display: none; }
  </style>
</head>
<body>
  <div class="row">
    <div class="status" id="status">Disconnected</div>
    <button id="connect">Connect</button>
    <button id="disconnect" class="secondary">Disconnect</button>
  </div>
  <div class="muted" id="url"></div>
  <div class="row" id="actions">
    <button id="secret" class="secondary hidden">Enter Gateway secret</button>
    <button id="approve" class="secondary hidden">Copy approval command</button>
    <button id="settings" class="secondary">Gateway settings</button>
  </div>
  <p class="muted" id="pairing"></p>
  <label class="muted" for="session">Session</label>
  <select id="session"></select>
  <div id="messages"></div>
  <p class="muted hidden" id="older">Older messages are not loaded.</p>
  <div id="attachments"></div>
  <div class="row">
    <button id="attachSelection" class="secondary">Attach selection</button>
    <button id="attachFile" class="secondary">Attach file</button>
  </div>
  <textarea id="draft" placeholder="Message"></textarea>
  <div class="row">
    <button id="send">Send</button>
  </div>
  <script nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
  }
}
