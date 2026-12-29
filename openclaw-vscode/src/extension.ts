import * as vscode from "vscode";
import { CredentialStore } from "./credentials.js";
import { ChatViewProvider } from "./view.js";

export function activate(context: vscode.ExtensionContext): void {
  const provider = new ChatViewProvider(context, new CredentialStore(context.secrets));
  context.subscriptions.push(
    provider,
    vscode.window.registerWebviewViewProvider("openclaw.chat", provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand("openclaw.connect", () => provider.connect()),
    vscode.commands.registerCommand("openclaw.disconnect", () => provider.disconnect()),
    vscode.commands.registerCommand("openclaw.attachSelection", () => provider.attach("selection")),
    vscode.commands.registerCommand("openclaw.attachFile", () => provider.attach("file")),
    vscode.commands.registerCommand("openclaw.forgetDevice", () => provider.forgetDevice()),
  );
}

export function deactivate(): void {}
