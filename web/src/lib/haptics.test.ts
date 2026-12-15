import { beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({ nativo: true }));
const mocks = vi.hoisted(() => ({
  impact: vi.fn(() => Promise.resolve()),
  notification: vi.fn(() => Promise.resolve()),
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => estado.nativo },
}));

vi.mock("@capacitor/haptics", () => ({
  Haptics: { impact: mocks.impact, notification: mocks.notification },
  ImpactStyle: { Light: "LIGHT" },
  NotificationType: { Success: "SUCCESS", Warning: "WARNING" },
}));

import { hapticSuccess, hapticTap, hapticWarning } from "./haptics";

describe("feedback tatico", () => {
  beforeEach(() => {
    mocks.impact.mockClear();
    mocks.notification.mockClear();
  });

  it("no APK vibra no toque e nas confirmacoes", () => {
    estado.nativo = true;
    hapticTap();
    hapticSuccess();
    hapticWarning();
    expect(mocks.impact).toHaveBeenCalledWith({ style: "LIGHT" });
    expect(mocks.notification).toHaveBeenNthCalledWith(1, { type: "SUCCESS" });
    expect(mocks.notification).toHaveBeenNthCalledWith(2, { type: "WARNING" });
  });

  it("no navegador nao chama o plugin", () => {
    estado.nativo = false;
    hapticTap();
    hapticSuccess();
    hapticWarning();
    expect(mocks.impact).not.toHaveBeenCalled();
    expect(mocks.notification).not.toHaveBeenCalled();
  });
});
