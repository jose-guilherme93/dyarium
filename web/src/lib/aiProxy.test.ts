import { afterEach, describe, expect, it, vi } from "vitest";
import { chatRequest, transcribeRequest } from "./aiProxy";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("proxy de IA", () => {
  it("sem backend configurado, chama o provedor direto (app e dev)", () => {
    vi.stubEnv("VITE_ADMIN_API", "");
    expect(chatRequest("https://opencode.ai/inference/go/openai/v1")).toEqual({
      url: "https://opencode.ai/inference/go/openai/v1/chat/completions",
      headers: {},
    });
    expect(transcribeRequest("https://api.deepgram.com/v1/listen?model=nova-2")).toEqual({
      url: "https://api.deepgram.com/v1/listen?model=nova-2",
      headers: {},
    });
  });

  it("com backend, o chat passa pelo Worker com a base do provedor", () => {
    vi.stubEnv("VITE_ADMIN_API", "https://dyarium-api.exemplo.workers.dev/");
    expect(chatRequest("https://opencode.ai/inference/go/openai/v1/")).toEqual({
      url: "https://dyarium-api.exemplo.workers.dev/ai/chat",
      headers: { "X-Provider-Base": "https://opencode.ai/inference/go/openai/v1" },
    });
  });

  it("com backend, a transcricao leva os parametros para o Worker", () => {
    vi.stubEnv("VITE_ADMIN_API", "https://dyarium-api.exemplo.workers.dev");
    expect(transcribeRequest("https://api.deepgram.com/v1/listen?model=nova-2&language=pt")).toEqual({
      url: "https://dyarium-api.exemplo.workers.dev/ai/transcribe?model=nova-2&language=pt",
      headers: {},
    });
  });
});
