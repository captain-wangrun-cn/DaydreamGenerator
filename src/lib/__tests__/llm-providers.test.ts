import { afterEach, describe, expect, it, vi } from "vitest";
import { buildProviderPayload, enforceInterviewBeforeSubmit, isGeminiProvider, makeLocalDraft, normalizeGeminiBaseUrl, sendLlmTurn, unsupportedMediaWarning } from "@/lib/llm/providers";
import { buildEditUserPrompt, buildUserPrompt, editorSystemPrompt } from "@/lib/llm/prompt";
import { geminiEditorTools, geminiTools, openAiEditorTools } from "@/lib/llm/tools";
import { detectMediaKind } from "@/lib/media";
import type { LlmTurnRequest, MediaAttachment } from "@/lib/llm/types";
import { normalizeCard } from "@/lib/card-schema";
import { POST as listModelsPost } from "@/app/api/models/route";

const baseRequest: LlmTurnRequest = {
  config: {
    provider: "openai",
    apiKey: "test",
    model: "test"
  },
  kind: "character",
  prompt: "做一个星港店主",
  answers: "",
  messages: [],
  media: []
};

describe("LLM provider guardrails", () => {
  it("blocks direct card submission before an interview answer exists", () => {
    const result = enforceInterviewBeforeSubmit({
      action: "submit_card",
      status: "draft",
      card: normalizeCard({
        name: "星港店主",
        description: "会在凌晨开门的旧星港店主。"
      }, "character")
    }, baseRequest);

    expect(result.action).toBe("ask_user");
    if (result.action === "ask_user") {
      expect(result.questions[0]?.options).toHaveLength(3);
    }
  });

  it("allows card submission after interview answers exist", () => {
    const result = enforceInterviewBeforeSubmit({
      action: "submit_card",
      status: "draft",
      card: normalizeCard({
        name: "星港店主",
        description: "会在凌晨开门的旧星港店主。"
      }, "character")
    }, {
      ...baseRequest,
      answers: "1. 关系张力\n回答：日常相遇"
    });

    expect(result.action).toBe("submit_card");
  });

  it("passes the selected first-message language into the user prompt", () => {
    const prompt = buildUserPrompt({
      ...baseRequest,
      language: "en-US"
    });

    expect(prompt).toContain("English");
    expect(prompt).toContain("first_mes");
  });

  it("uses selected language for local draft first message", () => {
    const result = makeLocalDraft({
      kind: "character",
      prompt: "星港店主",
      answers: "",
      language: "ja-JP"
    });

    expect(result.action).toBe("submit_card");
    if (result.action === "submit_card") {
      expect(result.card.data.first_mes).toBe("こんにちは、ずっとあなたを待っていました。");
    }
  });
});

describe("AI edit mode", () => {
  const testCard = normalizeCard({
    name: "星港店主",
    description: "会在凌晨开门的旧星港店主。",
    personality: "沉默寡言，偶尔露出温柔的眼神。"
  }, "character");

  it("allows card submission when skipInterview is true without any answers", () => {
    const result = enforceInterviewBeforeSubmit({
      action: "submit_card",
      status: "draft",
      card: testCard
    }, {
      ...baseRequest,
      skipInterview: true,
      currentCard: testCard
    });

    expect(result.action).toBe("submit_card");
  });

  it("editorSystemPrompt does not contain ask_user restrictions", () => {
    const prompt = editorSystemPrompt();
    expect(prompt).not.toContain("至少一轮 ask_user");
    expect(prompt).not.toContain("先 ask_user 再 submit_card");
    expect(prompt).toContain("编辑");
    expect(prompt).toContain("submit_card");
  });

  it("buildEditUserPrompt includes card JSON and instruction", () => {
    const prompt = buildEditUserPrompt({
      currentCard: testCard,
      prompt: "把性格改成更冷酷",
      language: "zh-CN",
      messages: []
    });

    expect(prompt).toContain("星港店主");
    expect(prompt).toContain("把性格改成更冷酷");
    expect(prompt).toContain("submit_card");
  });

  it("openAiEditorTools excludes ask_user", () => {
    const tools = openAiEditorTools();
    const toolNames = tools.map((tool) => tool.function.name);
    expect(toolNames).toContain("submit_card");
    expect(toolNames).toContain("web_search");
    expect(toolNames).not.toContain("ask_user");
  });

  it("buildProviderPayload uses editor prompt when skipInterview is true", () => {
    const payload = buildProviderPayload({
      ...baseRequest,
      prompt: "把性格改成更冷酷",
      currentCard: testCard,
      skipInterview: true
    });

    const body = JSON.parse(payload.init.body as string);
    const systemMessage = body.messages?.[0]?.content;
    expect(systemMessage).toBeDefined();
    expect(systemMessage).toContain("编辑");
    expect(systemMessage).not.toContain("至少一轮 ask_user");
  });
});

describe("wris account channel", () => {
  const wrisRequest: LlmTurnRequest = {
    ...baseRequest,
    config: { provider: "wris", apiKey: "", model: "high" }
  };

  it("builds an OpenAI-compatible payload pointed at the wris relay without any API key", () => {
    const payload = buildProviderPayload(wrisRequest);
    expect(payload.url).toBe("https://api.wris.me/ai/v1/chat/completions");

    const headers = payload.init.headers as Record<string, string>;
    expect(headers["Authorization"]).toBeUndefined();
    expect(headers["cookie"]).toBeUndefined();

    const body = JSON.parse(payload.init.body as string);
    expect(body.model).toBe("high");
    expect(body.messages[0].role).toBe("system");
  });

  it("injects the wris session cookie when proxying through the backend", () => {
    const payload = buildProviderPayload(wrisRequest, { wrisCookie: "wris_session=abc" });
    const headers = payload.init.headers as Record<string, string>;
    expect(headers["cookie"]).toBe("wris_session=abc");
    // Node 端没有 window，不设置 credentials；浏览器端由 buildWrisPayload 加上 include
    expect(payload.init.credentials).toBeUndefined();
  });

  it("edit mode (skipInterview) keeps the same relay endpoint and injects the cookie", () => {
    const payload = buildProviderPayload({
      ...wrisRequest,
      prompt: "把性格改成更冷酷",
      currentCard: normalizeCard({ name: "星港店主", description: "会在凌晨开门的旧星港店主。" }, "character"),
      skipInterview: true
    }, { wrisCookie: "wris_session=abc" });

    expect(payload.url).toBe("https://api.wris.me/ai/v1/chat/completions");
    const body = JSON.parse(payload.init.body as string);
    expect(String(body.messages[0].content)).toContain("编辑");
    expect(JSON.stringify(body)).not.toContain("wris_session");
  });
});

describe("search round guardrails", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("strips web_search and web_fetch when disableSearch is true across providers", () => {
    const openAiPayload = buildProviderPayload(baseRequest, { disableSearch: true });
    const openAiBody = JSON.parse(openAiPayload.init.body as string);
    const openAiToolNames = (openAiBody.tools as Array<{ function: { name: string } }>).map((t) => t.function.name);
    expect(openAiToolNames).toEqual(["ask_user", "submit_card"]);
    expect(String(openAiBody.messages[0].content)).toContain("次数已达上限");

    const anthropicPayload = buildProviderPayload({
      ...baseRequest,
      config: { provider: "anthropic", apiKey: "test", model: "claude-test" }
    }, { disableSearch: true });
    const anthropicBody = JSON.parse(anthropicPayload.init.body as string);
    const anthropicToolNames = (anthropicBody.tools as Array<{ name: string }>).map((t) => t.name);
    expect(anthropicToolNames).toEqual(["ask_user", "submit_card"]);

    const geminiPayload = buildProviderPayload({
      ...baseRequest,
      config: { provider: "gemini", apiKey: "test", model: "gemini-test" }
    }, { disableSearch: true });
    const geminiBody = JSON.parse(geminiPayload.init.body as string);
    const geminiToolNames = (geminiBody.tools[0].functionDeclarations as Array<{ name: string }>).map((t) => t.name);
    expect(geminiToolNames).toEqual(["ask_user", "submit_card"]);
  });

  it("strips only web_search when disableWebSearch is true", () => {
    const payload = buildProviderPayload(baseRequest, { disableWebSearch: true });
    const body = JSON.parse(payload.init.body as string);
    const toolNames = (body.tools as Array<{ function: { name: string } }>).map((t) => t.function.name);
    expect(toolNames).toEqual(["web_fetch", "ask_user", "submit_card"]);
  });

  it("disables search tools on the final round so the model finishes instead of exceeding search rounds", async () => {
    const seenToolSets: string[][] = [];
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      const toolNames = (body.tools as Array<{ function: { name: string } }>).map((t) => t.function.name);
      seenToolSets.push(toolNames);

      const responseBody = toolNames.includes("web_search")
        ? {
          choices: [{
            message: {
              tool_calls: [{
                function: {
                  name: "web_search",
                  arguments: JSON.stringify({ query: `query-${seenToolSets.length}` })
                }
              }]
            }
          }]
        }
        : {
          choices: [{
            message: {
              tool_calls: [{
                function: {
                  name: "ask_user",
                  arguments: JSON.stringify({
                    message: "已收集资料，先确认几个设定。",
                    questions: [{
                      question: "想从哪个时间点开场？",
                      options: [
                        { label: "初次相遇" },
                        { label: "深夜重逢" },
                        { label: "危机前夕" }
                      ]
                    }]
                  })
                }
              }]
            }
          }]
        };

      return new Response(JSON.stringify(responseBody), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    });

    const searchSpy = vi.fn(async (query: string) => [
      { title: query, url: "https://example.com", content: "snippet" }
    ]);

    const result = await sendLlmTurn(baseRequest, undefined, {
      search: searchSpy,
      maxSearchRounds: 2
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(searchSpy).toHaveBeenCalledTimes(2);
    expect(seenToolSets[0]).toContain("web_search");
    expect(seenToolSets[1]).toContain("web_search");
    expect(seenToolSets[2]).toEqual(["ask_user", "submit_card"]);
    expect(result.action).toBe("ask_user");
    expect(result.searches).toEqual(["query-1", "query-2"]);
  });

  it("handles missing Tavily key gracefully and disables web_search on subsequent rounds", async () => {
    const seenToolSets: string[][] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      const toolNames = (body.tools as Array<{ function: { name: string } }>).map((t) => t.function.name);
      seenToolSets.push(toolNames);

      const responseBody = seenToolSets.length === 1
        ? {
          choices: [{
            message: {
              tool_calls: [{
                function: {
                  name: "web_search",
                  arguments: JSON.stringify({ query: "角色资料" })
                }
              }]
            }
          }]
        }
        : {
          choices: [{
            message: {
              tool_calls: [{
                function: {
                  name: "ask_user",
                  arguments: JSON.stringify({
                    questions: [{
                      question: "希望采用哪种性格基调？",
                      options: [
                        { label: "克制温柔" },
                        { label: "冷峻毒舌" },
                        { label: "古灵精怪" }
                      ]
                    }]
                  })
                }
              }]
            }
          }]
        };

      return new Response(JSON.stringify(responseBody), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    });

    const result = await sendLlmTurn(baseRequest, undefined, {
      search: async () => {
        throw new Error("No Tavily API key available.");
      }
    });

    expect(seenToolSets[0]).toContain("web_search");
    expect(seenToolSets[1]).not.toContain("web_search");
    expect(seenToolSets[1]).toContain("web_fetch");
    expect(result.action).toBe("ask_user");
  });
});

describe("Gemini-compatible provider and video media", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const sampleImage: MediaAttachment = {
    id: "img-1",
    name: "scene.png",
    mimeType: "image/png",
    kind: "image",
    dataUrl: "data:image/png;base64,aW1hZ2U=",
    size: 1024
  };

  const sampleVideo: MediaAttachment = {
    id: "vid-1",
    name: "clip.mp4",
    mimeType: "video/mp4",
    kind: "video",
    dataUrl: "data:video/mp4;base64,dmlkZW8=",
    size: 2 * 1024 * 1024
  };

  const sampleText: MediaAttachment = {
    id: "txt-1",
    name: "lore.md",
    mimeType: "text/markdown",
    kind: "text",
    dataUrl: `data:text/markdown;base64,${Buffer.from("世界观设定").toString("base64")}`,
    size: 128
  };

  it("identifies gemini and gemini-compatible providers", () => {
    expect(isGeminiProvider("gemini")).toBe(true);
    expect(isGeminiProvider("gemini-compatible")).toBe(true);
    expect(isGeminiProvider("openai")).toBe(false);
    expect(isGeminiProvider("openai-compatible")).toBe(false);
    expect(isGeminiProvider("anthropic")).toBe(false);
    expect(isGeminiProvider("wris")).toBe(false);
  });

  it("builds a custom Gemini-compatible payload and normalizes baseUrl and model prefix", () => {
    const payload = buildProviderPayload({
      ...baseRequest,
      config: {
        provider: "gemini-compatible",
        apiKey: "gem-test-key",
        model: "models/gemini-2.5-flash",
        baseUrl: "https://proxy.example.com/v1beta/models/"
      },
      media: [sampleImage, sampleVideo, sampleText]
    });

    expect(payload.url).toBe("https://proxy.example.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse&key=gem-test-key");
    expect(payload.fallbackUrl).toBe("https://proxy.example.com/v1beta/models/gemini-2.5-flash:generateContent?key=gem-test-key");
    const headers = payload.init.headers as Record<string, string>;
    expect(headers["x-goog-api-key"]).toBe("gem-test-key");

    const body = JSON.parse(payload.init.body as string);
    const parts = body.contents[0].parts as Array<{ text?: string; inlineData?: { mimeType: string; data: string } }>;
    expect(parts).toHaveLength(3);
    expect(parts[0].text).toContain("世界观设定");
    expect(parts[1].inlineData).toEqual({ mimeType: "image/png", data: "aW1hZ2U=" });
    expect(parts[2].inlineData).toEqual({ mimeType: "video/mp4", data: "dmlkZW8=" });
  });

  it("requires baseUrl for gemini-compatible provider", () => {
    expect(() => buildProviderPayload({
      ...baseRequest,
      config: {
        provider: "gemini-compatible",
        apiKey: "gem-test-key",
        model: "gemini-2.5-flash",
        baseUrl: ""
      }
    })).toThrow("Gemini-compatible providers need a base URL.");
  });

  it("sends image and video inlineData in Gemini edit mode and disables search tools when requested", () => {
    const testCard = normalizeCard({ name: "星港店主", description: "会在凌晨开门的旧星港店主。" }, "character");
    const payload = buildProviderPayload({
      ...baseRequest,
      config: {
        provider: "gemini-compatible",
        apiKey: "gem-test-key",
        model: "gemini-2.5-pro",
        baseUrl: "https://proxy.example.com/v1beta"
      },
      media: [sampleImage, sampleVideo, sampleText],
      currentCard: testCard,
      skipInterview: true
    }, { disableSearch: true });

    const body = JSON.parse(payload.init.body as string);
    const parts = body.contents[0].parts as Array<{ text?: string; inlineData?: { mimeType: string; data: string } }>;
    expect(parts).toHaveLength(3);
    expect(parts[1].inlineData?.mimeType).toBe("image/png");
    expect(parts[2].inlineData?.mimeType).toBe("video/mp4");

    const toolNames = (body.tools[0].functionDeclarations as Array<{ name: string }>).map((t) => t.name);
    expect(toolNames).toEqual(["submit_card"]);
  });

  it("parses stringified functionCall args and reports blocked Gemini responses clearly", () => {
    const payload = buildProviderPayload({
      ...baseRequest,
      config: {
        provider: "gemini-compatible",
        apiKey: "gem-test-key",
        model: "gemini-2.5-flash",
        baseUrl: "https://proxy.example.com/v1beta"
      }
    });

    const parsed = payload.parser({
      candidates: [{
        content: {
          parts: [{
            functionCall: {
              name: "ask_user",
              args: JSON.stringify({
                questions: [{
                  question: "角色说话更偏哪种语气？",
                  options: [{ label: "冷静" }, { label: "毒舌" }, { label: "温柔" }]
                }]
              })
            }
          }]
        }
      }]
    }, "character");

    expect(parsed.action).toBe("ask_user");

    expect(() => payload.parser({
      promptFeedback: { blockReason: "SAFETY" }
    }, "character")).toThrow("SAFETY");
  });

  it("warns about videos only for non-Gemini providers or oversized inline videos", () => {
    expect(unsupportedMediaWarning("gemini", [sampleVideo])).toBeNull();
    expect(unsupportedMediaWarning("gemini-compatible", [sampleVideo])).toBeNull();
    expect(unsupportedMediaWarning("openai", [sampleVideo])).toContain("Gemini / Gemini-Compatible");
    expect(unsupportedMediaWarning("wris", [sampleVideo])).toContain("Gemini / Gemini-Compatible");
    expect(unsupportedMediaWarning("gemini-compatible", [{ ...sampleVideo, size: 16 * 1024 * 1024 }])).toContain("inlineData");
  });

  it("detects video files by extension when browser MIME type is empty or generic", () => {
    expect(detectMediaKind("", "demo.mkv")).toBe("video");
    expect(detectMediaKind("application/octet-stream", "clip.MOV")).toBe("video");
    expect(detectMediaKind("video/webm", "clip.webm")).toBe("video");
    expect(detectMediaKind("", "notes.md")).toBe("text");
  });

  it("appends /v1beta for bare Gemini origin URLs and detects HTML SPA fallbacks clearly", async () => {
    expect(normalizeGeminiBaseUrl("https://newapi.example.com")).toBe("https://newapi.example.com/v1beta");
    expect(normalizeGeminiBaseUrl("https://newapi.example.com/")).toBe("https://newapi.example.com/v1beta");
    expect(normalizeGeminiBaseUrl("https://newapi.example.com/models")).toBe("https://newapi.example.com/v1beta");
    expect(normalizeGeminiBaseUrl("https://newapi.example.com/v1beta/")).toBe("https://newapi.example.com/v1beta");
    expect(normalizeGeminiBaseUrl("https://newapi.example.com/v1")).toBe("https://newapi.example.com/v1");
    expect(normalizeGeminiBaseUrl("https://proxy.example.com/custom-gemini")).toBe("https://proxy.example.com/custom-gemini");

    const payload = buildProviderPayload({
      ...baseRequest,
      config: {
        provider: "gemini",
        apiKey: "gem-test-key",
        model: "gemini-2.5-flash",
        baseUrl: "https://newapi.example.com"
      }
    });
    expect(payload.url).toBe("https://newapi.example.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse&key=gem-test-key");
    expect(payload.fallbackUrl).toBe("https://newapi.example.com/v1beta/models/gemini-2.5-flash:generateContent?key=gem-test-key");

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("<!doctype html><html><title>New API</title></html>", {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" }
      })
    );

    await expect(sendLlmTurn({
      ...baseRequest,
      config: {
        provider: "gemini-compatible",
        apiKey: "gem-test-key",
        model: "gemini-2.5-flash",
        baseUrl: "https://newapi.example.com/wrong"
      }
    })).rejects.toThrow("HTML page instead of JSON");
  });

  it("sanitizes Gemini tool schemas to remove unsupported JSON Schema keywords and empty objects", () => {
    const checkSchema = (node: unknown) => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) {
        node.forEach(checkSchema);
        return;
      }
      const record = node as Record<string, unknown>;
      expect(record).not.toHaveProperty("additionalProperties");
      expect(record).not.toHaveProperty("const");
      if (record.type === "object") {
        expect(record.properties && typeof record.properties === "object" && Object.keys(record.properties as object).length > 0).toBe(true);
      }
      Object.values(record).forEach(checkSchema);
    };

    const genTools = geminiTools("normal");
    const editTools = geminiEditorTools();
    checkSchema(genTools);
    checkSchema(editTools);

    const submitCard = genTools[0].functionDeclarations.find((tool) => tool.name === "submit_card");
    const cardProps = ((submitCard?.parameters as Record<string, unknown>).properties as Record<string, Record<string, unknown>>).card;
    const specProp = (cardProps.properties as Record<string, Record<string, unknown>>).spec;
    expect(specProp.enum).toEqual(["chara_card_v2"]);
    const dataProps = ((cardProps.properties as Record<string, Record<string, unknown>>).data.properties) as Record<string, unknown>;
    expect(dataProps).not.toHaveProperty("extensions");
  });

  it("parses Gemini SSE streams with split JSON tokens, thought parts, and falls back on 404", async () => {
    const payload = buildProviderPayload({
      ...baseRequest,
      config: {
        provider: "gemini-compatible",
        apiKey: "gem-test-key",
        model: "gemini-2.5-flash",
        baseUrl: "https://proxy.example.com/v1beta"
      }
    });

    const sseBody = [
      `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: "分析视频内容", thought: true }] } }] })}`,
      `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: "并提炼角色关系。", thought: true }] } }] })}`,
      `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"action":"ask_' }] } }] })}`,
      `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'user","questions":[{"question":"想用哪种开场？","options":[{"label":"雨夜"},{"label":"白昼"},{"label":"深夜"}]}]}' }] }, finishReason: "STOP" }] })}`,
      `data: [DONE]`
    ].join("\n\n");

    const parsed = payload.parser(sseBody, "character");
    expect(parsed.action).toBe("ask_user");
    if (parsed.action === "ask_user") {
      expect(parsed.thinking).toBe("分析视频内容并提炼角色关系。");
      expect(parsed.questions[0]?.question).toBe("想用哪种开场？");
    }

    // Fallback to :generateContent when :streamGenerateContent returns 404
    const seenUrls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      seenUrls.push(String(url));
      if (String(url).includes(":streamGenerateContent")) {
        return new Response(JSON.stringify({ error: { message: "Not Found" } }), {
          status: 404,
          headers: { "Content-Type": "application/json" }
        });
      }
      return new Response(JSON.stringify({
        candidates: [{
          content: {
            parts: [{
              functionCall: {
                name: "ask_user",
                args: {
                  questions: [{
                    question: "希望什么关系？",
                    options: [{ label: "宿敌" }, { label: "青梅" }, { label: "陌生人" }]
                  }]
                }
              }
            }]
          }
        }]
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    });

    const fallbackResult = await sendLlmTurn({
      ...baseRequest,
      config: {
        provider: "gemini-compatible",
        apiKey: "gem-test-key",
        model: "gemini-2.5-flash",
        baseUrl: "https://proxy.example.com/v1beta"
      }
    });

    expect(fallbackResult.action).toBe("ask_user");
    expect(seenUrls).toHaveLength(2);
    expect(seenUrls[0]).toContain(":streamGenerateContent");
    expect(seenUrls[1]).toContain(":generateContent");
  });

  it("lists Gemini-compatible models via /api/models", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({
        models: [
          { name: "models/gemini-2.5-pro", supportedGenerationMethods: ["generateContent"] },
          { name: "models/text-embedding-004", supportedGenerationMethods: ["embedContent"] },
          { name: "models/gemini-2.5-flash", supportedGenerationMethods: ["generateContent", "streamGenerateContent"] }
        ]
      }), { status: 200, headers: { "Content-Type": "application/json" } })
    );

    const req = new Request("http://localhost/api/models", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "gemini-compatible",
        apiKey: "gem-test-key",
        baseUrl: "https://proxy.example.com/v1beta/"
      })
    });

    const res = await listModelsPost(req);
    const json = await res.json() as { models: string[] };

    expect(res.status).toBe(200);
    expect(json.models).toEqual(["gemini-2.5-flash", "gemini-2.5-pro"]);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://proxy.example.com/v1beta/models?key=gem-test-key",
      expect.objectContaining({
        headers: expect.objectContaining({ "x-goog-api-key": "gem-test-key" })
      })
    );
  });
});
