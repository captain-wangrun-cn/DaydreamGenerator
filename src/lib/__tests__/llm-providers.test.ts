import { afterEach, describe, expect, it, vi } from "vitest";
import { buildProviderPayload, enforceInterviewBeforeSubmit, makeLocalDraft, sendLlmTurn } from "@/lib/llm/providers";
import { buildEditUserPrompt, buildUserPrompt, editorSystemPrompt } from "@/lib/llm/prompt";
import { openAiEditorTools } from "@/lib/llm/tools";
import type { LlmTurnRequest } from "@/lib/llm/types";
import { normalizeCard } from "@/lib/card-schema";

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
