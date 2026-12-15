import { describe, expect, it } from "vitest";

import { isEmbeddedBrowser, notesMayBeLost } from "./storageDurability";

const CHROME =
  "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36";
const FIREFOX =
  "Mozilla/5.0 (Android 14; Mobile; rv:121.0) Gecko/121.0 Firefox/121.0";
const INSTAGRAM =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 300.0.0.0";
const ANDROID_WV =
  "Mozilla/5.0 (Linux; Android 13; SM-A536E; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/119.0 Mobile Safari/537.36";
const TELEGRAM =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Telegram/10.0";

describe("webview de outro aplicativo", () => {
  it("reconhece Instagram, Telegram e Android WebView", () => {
    expect(isEmbeddedBrowser(INSTAGRAM)).toBe(true);
    expect(isEmbeddedBrowser(TELEGRAM)).toBe(true);
    expect(isEmbeddedBrowser(ANDROID_WV)).toBe(true);
  });

  it("nao confunde Chrome nem Firefox com webview", () => {
    expect(isEmbeddedBrowser(CHROME)).toBe(false);
    expect(isEmbeddedBrowser(FIREFOX)).toBe(false);
  });

  it("so promete perda quando nao ha Drive", () => {
    expect(notesMayBeLost(true)).toBe(false);
    // O resultado depende do UA do ambiente de teste (jsdom): o que importa e
    // que com Drive conectado nunca ha risco.
    expect(() => notesMayBeLost(false)).not.toThrow();
  });

  it("no APK o armazenamento e do app, nao da aba", () => {
    expect(notesMayBeLost(false, true)).toBe(false);
    expect(notesMayBeLost(false, false)).toBe(isEmbeddedBrowser());
  });
});
