import { normalizeCard, type CardKind } from "@/lib/card-schema";
import { dataUrlToBase64, INLINE_VIDEO_WARN_BYTES } from "@/lib/media";
import { buildUserPrompt, buildEditUserPrompt, editorSystemPrompt, generatorSystemPrompt, getEditorFallbackJsonInstruction, getFallbackJsonInstruction } from "@/lib/llm/prompt";
import { anthropicTools, anthropicEditorTools, geminiTools, geminiEditorTools, openAiTools, openAiEditorTools } from "@/lib/llm/tools";
import { parseFallbackJson, parseLooseJson, parseToolResult } from "@/lib/llm/parse";
import type { LlmProgressListener, LlmTurnOrSearchResult, LlmTurnRequest, LlmTurnResult, MediaAttachment, ProviderPayload, WebSearchResultItem } from "@/lib/llm/types";

type WebSearchExecutor = (query: string, clientKey?: string) => Promise<WebSearchResultItem[]>;
type WebFetchExecutor = (url: string) => Promise<string>;

// wris 账户通道：api.wris.me 上的 OpenAI 兼容中转，上游 Key 在服务端，
// 浏览器直连时带 .wris.me 会话 Cookie（credentials: "include"）；
// 走后端代理时由 /api/llm 把请求里的 Cookie 注入 headers（见 wrisCookie）。
const WRIS_AI_RELAY = process.env.NEXT_PUBLIC_WRIS_AI_RELAY || "https://api.wris.me";

export type ProviderCallContext = {
  /** 服务端转发时携带的 wris 会话 Cookie（浏览器直连不需要，用 credentials） */
  wrisCookie?: string | null;
  /** 禁用全部搜索和网页抓取工具（如已达最大轮数） */
  disableSearch?: boolean;
  /** 仅禁用 web_search 工具（如未配置 Tavily API Key） */
  disableWebSearch?: boolean;
};

export class LlmRequestError extends Error {
  readonly detail: string;
  readonly status?: number;

  constructor(message: string, detail: string, status?: number) {
    super(message);
    this.name = "LlmRequestError";
    this.detail = detail;
    this.status = status;
  }
}

const GEMINI_OFFICIAL_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

export function isGeminiProvider(provider: string): boolean {
  return provider === "gemini" || provider === "gemini-compatible";
}

export function buildProviderPayload(request: LlmTurnRequest, ctx?: ProviderCallContext): ProviderPayload {
  if (request.skipInterview) {
    return buildEditProviderPayload(request, ctx);
  }
  switch (request.config.provider) {
    case "openai":
      return buildOpenAiPayload(request, "https://api.openai.com/v1", ctx);
    case "openai-compatible":
      return buildOpenAiPayload(request, request.config.baseUrl, ctx);
    case "anthropic":
      return buildAnthropicPayload(request, ctx);
    case "gemini":
      return buildGeminiPayload(request, GEMINI_OFFICIAL_BASE_URL, false, ctx);
    case "gemini-compatible":
      return buildGeminiPayload(request, request.config.baseUrl, false, ctx);
    case "wris":
      return buildWrisPayload(request, false, ctx);
    default:
      throw new Error("Unsupported provider.");
  }
}

export async function sendLlmTurn(
  request: LlmTurnRequest,
  onProgress?: LlmProgressListener,
  options: {
    search?: WebSearchExecutor;
    fetch?: WebFetchExecutor;
    wrisCookie?: string | null;
    disableWebSearch?: boolean;
    maxSearchRounds?: number;
    signal?: AbortSignal;
    timeoutMs?: number;
  } = {}
): Promise<LlmTurnResult> {
  const maxSearchRounds = options.maxSearchRounds ?? 5;
  const searches: string[] = [];
  const search = options.search ?? executeWebSearch;
  const fetchPage = options.fetch ?? executeWebFetch;
  let webSearchUnavailable = Boolean(options.disableWebSearch);

  for (let round = 0; round <= maxSearchRounds; round++) {
    const isFinalRound = round === maxSearchRounds;
    const payload = buildProviderPayload(request, {
      wrisCookie: options.wrisCookie,
      disableSearch: isFinalRound,
      disableWebSearch: isFinalRound || webSearchUnavailable
    });
    await onProgress?.({ type: "provider_connecting", round });
    let activeUrl = payload.url;
    let fetched: { response: Response; json: unknown; responseText: string };
    const fetchOpts = {
      signal: options.signal,
      timeoutMs: options.timeoutMs,
      onConnected: (status: number) => onProgress?.({ type: "provider_connected", round, status }),
      onFirstByte: () => onProgress?.({ type: "provider_first_byte", round }),
      onChunk: (chunk: string) => onProgress?.({ type: "token", text: chunk })
    };
    try {
      fetched = await fetchLlmWithRetry(activeUrl, payload.init, fetchOpts);
      if (
        !fetched.response.ok
        && payload.fallbackUrl
        && (fetched.response.status === 404 || fetched.response.status === 405 || fetched.response.status === 501)
      ) {
        activeUrl = payload.fallbackUrl;
        fetched = await fetchLlmWithRetry(activeUrl, payload.init, fetchOpts);
      }
    } catch (error) {
      // Emit checkpoint so frontend can resume from accumulated search context
      if (searches.length > 0) {
        await onProgress?.({ type: "search_progress", searches: [...searches], messages: [...request.messages] });
      }
      const message = error instanceof Error ? error.message : "Network request failed.";
      throw new LlmRequestError(
        `LLM request failed: ${message}`,
        formatProviderRequestFailureDetail(activeUrl, request.config.provider, error)
      );
    }

    const { response, json, responseText } = fetched;

    if (!response.ok) {
      if (searches.length > 0) {
        await onProgress?.({ type: "search_progress", searches: [...searches], messages: [...request.messages] });
      }
      const message = extractProviderError(json) ?? response.statusText;
      throw new LlmRequestError(
        `LLM request failed: ${message}`,
        formatProviderErrorDetail(activeUrl, request.config.provider, response, responseText, json),
        response.status
      );
    }

    let parsed: LlmTurnOrSearchResult;
    try {
      if (isHtmlResponse(response, responseText)) {
        throw new Error("Endpoint returned an HTML page instead of JSON. Please check your Base URL (Gemini endpoints usually require /v1beta).");
      }
      parsed = payload.parser(json, request.kind);
    } catch (error) {
      if (searches.length > 0) {
        await onProgress?.({ type: "search_progress", searches: [...searches], messages: [...request.messages] });
      }
      const message = error instanceof Error ? error.message : "LLM response parsing failed.";
      throw new LlmRequestError(
        `LLM response parsing failed: ${message}`,
        formatProviderErrorDetail(activeUrl, request.config.provider, response, responseText, json, error),
        response.status
      );
    }

    const result = enforceInterviewBeforeSubmit(parsed, request);

    if (result.action !== "web_search" && result.action !== "web_fetch") {
      if (searches.length > 0) {
        result.searches = searches;
      }
      return result;
    }

    if (isFinalRound) {
      throw new Error("LLM exceeded maximum search rounds.");
    }

    const remainingRounds = maxSearchRounds - round - 1;
    const continuationHint = buildSearchContinuationHint(remainingRounds, Boolean(request.skipInterview));

    if (result.action === "web_search") {
      searches.push(result.query);
      await onProgress?.({ type: "web_search", round, query: result.query });
      let searchSummary: string;
      try {
        const searchResults = await search(result.query, request.config.tavilyKey);
        searchSummary = formatSearchResults(searchResults);
      } catch (searchError) {
        const reason = searchError instanceof Error ? searchError.message : "Search failed";
        if (/tavily|api key|未配置/i.test(reason)) {
          webSearchUnavailable = true;
        }
        searchSummary = `搜索未能执行（${reason}）。请不要重复调用 web_search，直接基于已有信息继续。`;
      }

      request = {
        ...request,
        messages: [
          ...request.messages,
          { role: "assistant", content: `[web_search: ${result.query}]` },
          { role: "user", content: `搜索结果：\n${searchSummary}\n\n${continuationHint}` }
        ]
      };
    } else {
      searches.push(`[fetch] ${result.url}`);
      await onProgress?.({ type: "web_fetch", round, url: result.url });
      let fetchContent: string;
      try {
        fetchContent = await fetchPage(result.url);
      } catch (fetchError) {
        const reason = fetchError instanceof Error ? fetchError.message : "Fetch failed";
        fetchContent = `网页抓取失败（${reason}）。`;
      }

      request = {
        ...request,
        messages: [
          ...request.messages,
          { role: "assistant", content: `[web_fetch: ${result.url}]` },
          { role: "user", content: `网页内容：\n${fetchContent || "未能获取到内容。"}\n\n${continuationHint}` }
        ]
      };
    }

    // Emit checkpoint after successful search round
    await onProgress?.({ type: "search_progress", searches: [...searches], messages: [...request.messages] });
  }

  throw new Error("Unexpected end of search loop.");
}

function buildSearchContinuationHint(remainingRounds: number, isEdit: boolean): string {
  if (remainingRounds <= 0) {
    return isEdit
      ? "搜索与网页抓取次数已达上限，禁止再调用 web_search 或 web_fetch。请立即基于已有信息调用 submit_card 提交修改后的卡片。"
      : "搜索与网页抓取次数已达上限，禁止再调用 web_search 或 web_fetch。请立即基于已有信息调用 ask_user 提问，或（如已完成采访）调用 submit_card 提交角色卡。";
  }

  return isEdit
    ? `请根据以上资料继续编辑角色卡（最多还可再搜索或抓取 ${remainingRounds} 次）。`
    : `请根据以上资料继续生成角色卡，或提出更多问题（最多还可再搜索或抓取 ${remainingRounds} 次）。`;
}

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);
const DEFAULT_CONNECT_TIMEOUT_MS = 90_000;
const DEFAULT_IDLE_CHUNK_TIMEOUT_MS = 60_000;
const SLOW_ATTEMPT_NO_RETRY_MS = 25_000;

/**
 * Fetch an LLM endpoint with retry on transient failures (network errors,
 * 429 rate limits, 5xx). Non-retryable responses (e.g. 400/401) are returned
 * as-is for the caller to handle. Uses exponential backoff with jitter,
 * enforces connect/idle timeouts so hung upstreams fail fast instead of
 * exhausting serverless runtime limits, and skips blind retries after slow attempts.
 */
export async function fetchLlmWithRetry(
  url: string,
  init: RequestInit,
  options: {
    retries?: number;
    baseDelayMs?: number;
    timeoutMs?: number;
    idleTimeoutMs?: number;
    signal?: AbortSignal;
    onConnected?: (status: number) => void | Promise<void>;
    onFirstByte?: () => void | Promise<void>;
    onChunk?: (chunk: string) => void | Promise<void>;
  } = {}
): Promise<{ response: Response; json: unknown; responseText: string }> {
  const retries = options.retries ?? 2;
  const baseDelayMs = options.baseDelayMs ?? 600;
  const connectTimeoutMs = options.timeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS;
  const idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_CHUNK_TIMEOUT_MS;
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const startedAt = Date.now();
    const controller = new AbortController();
    let timedOutReason = "";

    const onExternalAbort = () => {
      controller.abort(options.signal?.reason);
    };
    if (options.signal) {
      if (options.signal.aborted) {
        throw new Error("请求已取消或超出服务端最长等待时间。");
      }
      options.signal.addEventListener("abort", onExternalAbort, { once: true });
    }

    let timer: ReturnType<typeof setTimeout> | undefined = setTimeout(() => {
      timedOutReason = `上游模型超过 ${Math.round(connectTimeoutMs / 1000)} 秒未返回响应头（建议开启「浏览器直连优先」或检查中转站速度）。`;
      controller.abort();
    }, connectTimeoutMs);

    const resetIdleTimer = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timedOutReason = `上游模型流式响应中断（超过 ${Math.round(idleTimeoutMs / 1000)} 秒无新数据）。`;
        controller.abort();
      }, idleTimeoutMs);
    };

    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      resetIdleTimer();
      await options.onConnected?.(response.status);
      const responseText = await readResponseText(response, {
        onFirstByte: response.ok ? options.onFirstByte : undefined,
        onChunk: async (chunk) => {
          resetIdleTimer();
          if (response.ok) {
            await options.onChunk?.(chunk);
          }
        }
      });
      const json = parseResponseJson(responseText);
      const elapsedMs = Date.now() - startedAt;

      if (
        response.ok
        || !RETRYABLE_STATUS.has(response.status)
        || attempt === retries
        || elapsedMs >= SLOW_ATTEMPT_NO_RETRY_MS
      ) {
        return { response, json, responseText };
      }
    } catch (error) {
      const elapsedMs = Date.now() - startedAt;
      lastError = timedOutReason
        ? new Error(timedOutReason)
        : options.signal?.aborted
          ? new Error("请求已取消或超出服务端最长等待时间。")
          : error;

      if (
        attempt === retries
        || Boolean(timedOutReason)
        || Boolean(options.signal?.aborted)
        || elapsedMs >= SLOW_ATTEMPT_NO_RETRY_MS
      ) {
        throw lastError;
      }
    } finally {
      if (timer) clearTimeout(timer);
      options.signal?.removeEventListener("abort", onExternalAbort);
    }

    const delay = baseDelayMs * 2 ** attempt + Math.random() * 250;
    await new Promise((resolve) => setTimeout(resolve, delay));
  }

  throw lastError instanceof Error ? lastError : new Error("LLM request failed after retries.");
}

function parseResponseJson(responseText: string): unknown {
  if (!responseText) {
    return {};
  }

  try {
    return JSON.parse(responseText);
  } catch {
    return responseText;
  }
}

async function readResponseText(
  response: Response,
  options: { onFirstByte?: () => void | Promise<void>; onChunk?: (chunk: string) => void | Promise<void> } = {}
): Promise<string> {
  if (!response.body) {
    const text = await response.text();
    if (text) {
      await options.onFirstByte?.();
      await options.onChunk?.(text);
    }
    return text;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let sawChunk = false;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }

      if (!sawChunk) {
        sawChunk = true;
        await options.onFirstByte?.();
      }
      const chunk = decoder.decode(value, { stream: true });
      text += chunk;
      await options.onChunk?.(chunk);
    }
  } finally {
    reader.releaseLock();
  }

  text += decoder.decode();
  return text;
}

export async function executeWebSearch(query: string, clientKey?: string): Promise<WebSearchResultItem[]> {
  const response = await fetch("/api/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, tavilyKey: clientKey })
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const message = (data as Record<string, unknown>)?.error ?? "Search failed";
    throw new Error(String(message));
  }

  const data = await response.json();
  return (data as { results: WebSearchResultItem[] }).results ?? [];
}

export async function executeWebFetch(url: string): Promise<string> {
  const response = await fetch("/api/fetch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url })
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const message = (data as Record<string, unknown>)?.error ?? "Fetch failed";
    throw new Error(String(message));
  }

  const data = await response.json();
  return (data as { content: string }).content ?? "";
}

export function formatSearchResults(results: WebSearchResultItem[]): string {
  if (results.length === 0) {
    return "未找到相关结果。";
  }

  return results
    .map((item, index) => `${index + 1}. ${item.title}\n   ${item.url}\n   ${item.content}`)
    .join("\n\n");
}

export function enforceInterviewBeforeSubmit(result: LlmTurnOrSearchResult, request: LlmTurnRequest): LlmTurnOrSearchResult {
  if (request.skipInterview) {
    return result;
  }
  if (result.action !== "submit_card" || hasCompletedInterview(request)) {
    return result;
  }

  return {
    action: "ask_user",
    message: "我还需要先确认几个会明显影响角色卡的设定。",
    thinking: result.thinking,
    questions: [
      {
        question: "这张角色卡最需要优先锁定哪一类核心设定？",
        options: [
          { label: "关系张力", description: "先确定角色和用户之间的亲疏、冲突或暧昧。" },
          { label: "人设口吻", description: "先确定说话方式、性格习惯和互动边界。" },
          { label: "开场情境", description: "先确定用户进入对话时发生了什么。" }
        ]
      }
    ],
    searches: result.searches
  };
}

function hasCompletedInterview(request: LlmTurnRequest): boolean {
  if (request.answers.trim()) {
    return true;
  }

  return request.messages.some((message) => (
    message.role === "user" && /回答[:：]/.test(message.content)
  ));
}

function buildEditProviderPayload(request: LlmTurnRequest, ctx?: ProviderCallContext): ProviderPayload {
  switch (request.config.provider) {
    case "openai":
      return buildEditOpenAiPayload(request, "https://api.openai.com/v1", ctx);
    case "openai-compatible":
      return buildEditOpenAiPayload(request, request.config.baseUrl, ctx);
    case "anthropic":
      return buildEditAnthropicPayload(request, ctx);
    case "gemini":
      return buildGeminiPayload(request, GEMINI_OFFICIAL_BASE_URL, true, ctx);
    case "gemini-compatible":
      return buildGeminiPayload(request, request.config.baseUrl, true, ctx);
    case "wris":
      return buildWrisPayload(request, true, ctx);
    default:
      throw new Error("Unsupported provider.");
  }
}

// wris 账户通道：OpenAI 兼容格式打到 api.wris.me 中转。
// request.config.apiKey 不携带真实 Key；浏览器直连靠 credentials 带 Cookie，
// 服务端代理靠 ctx.wrisCookie 注入（Node fetch 不会自动带 Cookie）。
function buildWrisPayload(request: LlmTurnRequest, edit: boolean, ctx?: ProviderCallContext): ProviderPayload {
  const headers: Record<string, string> = {
    "Content-Type": "application/json"
  };
  if (ctx?.wrisCookie) {
    headers["cookie"] = ctx.wrisCookie;
  }

  const init: RequestInit = {
    method: "POST",
    headers,
    body: JSON.stringify(buildOpenAiCompatibleBody(request, edit, ctx))
  };
  if (typeof window !== "undefined") {
    init.credentials = "include";
  }

  return {
    url: `${WRIS_AI_RELAY}/ai/v1/chat/completions`,
    init,
    parser: parseOpenAiResponse
  };
}

// OpenAI 兼容 chat/completions 请求体（官方 OpenAI / 自建兼容服务 / wris 中转共用）
function buildOpenAiCompatibleBody(request: LlmTurnRequest, edit: boolean, ctx?: ProviderCallContext): Record<string, unknown> {
  const prompt = edit ? buildEditUserPrompt(request) : buildUserPrompt(request);
  const searchOptions = { disableSearch: ctx?.disableSearch, disableWebSearch: ctx?.disableWebSearch };
  const content: unknown[] = [
    {
      type: "text",
      text: prompt
    }
  ];

  if (!edit) {
    content.push(...request.media
      .filter((item) => item.kind === "image")
      .map((item) => ({
        type: "image_url",
        image_url: {
          url: item.dataUrl
        }
      })));
  }

  const body: Record<string, unknown> = {
    model: request.config.model,
    messages: [
      {
        role: "system",
        content: edit
          ? `${editorSystemPrompt(searchOptions)}\n\n${getEditorFallbackJsonInstruction(searchOptions)}`
          : `${generatorSystemPrompt(request.mode, searchOptions)}\n\n${getFallbackJsonInstruction(searchOptions)}`
      },
      {
        role: "user",
        content
      }
    ],
    temperature: 0.8
  };

  if (request.config.useTools !== false) {
    body.tools = edit ? openAiEditorTools(searchOptions) : openAiTools(request.mode, searchOptions);
    body.tool_choice = "auto";
  } else {
    body.response_format = { type: "json_object" };
  }

  return body;
}

function buildEditOpenAiPayload(request: LlmTurnRequest, defaultBaseUrl?: string, ctx?: ProviderCallContext): ProviderPayload {
  const baseUrl = normalizeBaseUrl(request.config.baseUrl || defaultBaseUrl);
  if (!baseUrl) {
    throw new Error("OpenAI-compatible providers need a base URL.");
  }

  return {
    url: `${baseUrl}/chat/completions`,
    init: {
      method: "POST",
      headers: {
        Authorization: `Bearer ${request.config.apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(buildOpenAiCompatibleBody(request, true, ctx))
    },
    parser: parseOpenAiResponse
  };
}

function buildEditAnthropicPayload(request: LlmTurnRequest, ctx?: ProviderCallContext): ProviderPayload {
  const baseUrl = normalizeBaseUrl(request.config.baseUrl || "https://api.anthropic.com/v1");
  const prompt = buildEditUserPrompt(request);
  const searchOptions = { disableSearch: ctx?.disableSearch, disableWebSearch: ctx?.disableWebSearch };
  const content: unknown[] = [
    {
      type: "text",
      text: `${prompt}\n\n${getEditorFallbackJsonInstruction(searchOptions)}`
    }
  ];

  const body: Record<string, unknown> = {
    model: request.config.model,
    max_tokens: 4096,
    system: editorSystemPrompt(searchOptions),
    messages: [
      {
        role: "user",
        content
      }
    ]
  };

  if (request.config.useTools !== false) {
    body.tools = anthropicEditorTools(searchOptions);
  }

  return {
    url: `${baseUrl}/messages`,
    init: {
      method: "POST",
      headers: {
        "x-api-key": request.config.apiKey,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body)
    },
    parser: parseAnthropicResponse
  };
}

function buildOpenAiPayload(request: LlmTurnRequest, defaultBaseUrl?: string, ctx?: ProviderCallContext): ProviderPayload {
  const baseUrl = normalizeBaseUrl(request.config.baseUrl || defaultBaseUrl);
  if (!baseUrl) {
    throw new Error("OpenAI-compatible providers need a base URL.");
  }

  return {
    url: `${baseUrl}/chat/completions`,
    init: {
      method: "POST",
      headers: {
        Authorization: `Bearer ${request.config.apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(buildOpenAiCompatibleBody(request, false, ctx))
    },
    parser: parseOpenAiResponse
  };
}

function buildAnthropicPayload(request: LlmTurnRequest, ctx?: ProviderCallContext): ProviderPayload {
  const baseUrl = normalizeBaseUrl(request.config.baseUrl || "https://api.anthropic.com/v1");
  const prompt = buildUserPrompt(request);
  const searchOptions = { disableSearch: ctx?.disableSearch, disableWebSearch: ctx?.disableWebSearch };
  const content: unknown[] = [
    {
      type: "text",
      text: `${prompt}\n\n${getFallbackJsonInstruction(searchOptions)}`
    },
    ...request.media
      .filter((item) => item.kind === "image")
      .map((item) => ({
        type: "image",
        source: {
          type: "base64",
          media_type: item.mimeType,
          data: dataUrlToBase64(item.dataUrl)
        }
      }))
  ];

  const body: Record<string, unknown> = {
    model: request.config.model,
    max_tokens: 4096,
    system: generatorSystemPrompt(request.mode, searchOptions),
    messages: [
      {
        role: "user",
        content
      }
    ]
  };

  if (request.config.useTools !== false) {
    body.tools = anthropicTools(request.mode, searchOptions);
  }

  return {
    url: `${baseUrl}/messages`,
    init: {
      method: "POST",
      headers: {
        "x-api-key": request.config.apiKey,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body)
    },
    parser: parseAnthropicResponse
  };
}

function buildGeminiPayload(
  request: LlmTurnRequest,
  defaultBaseUrl: string | undefined,
  edit: boolean,
  ctx?: ProviderCallContext
): ProviderPayload {
  const baseUrl = normalizeGeminiBaseUrl(request.config.baseUrl || defaultBaseUrl);
  if (!baseUrl) {
    throw new Error("Gemini-compatible providers need a base URL.");
  }

  const searchOptions = { disableSearch: ctx?.disableSearch, disableWebSearch: ctx?.disableWebSearch };
  const prompt = edit
    ? `${editorSystemPrompt(searchOptions)}\n\n${getEditorFallbackJsonInstruction(searchOptions)}\n\n${buildEditUserPrompt(request)}`
    : `${generatorSystemPrompt(request.mode, searchOptions)}\n\n${getFallbackJsonInstruction(searchOptions)}\n\n${buildUserPrompt(request)}`;

  // 文本文件已通过 prompt 嵌入，仅把图片和视频作为 inlineData 发送
  const parts: unknown[] = [
    {
      text: prompt
    },
    ...request.media
      .filter((item) => item.kind === "image" || item.kind === "video")
      .map((item) => ({
        inlineData: {
          mimeType: item.mimeType,
          data: dataUrlToBase64(item.dataUrl)
        }
      }))
  ];

  const body: Record<string, unknown> = {
    contents: [
      {
        role: "user",
        parts
      }
    ],
    generationConfig: {
      temperature: 0.8
    }
  };

  if (request.config.useTools !== false) {
    body.tools = edit ? geminiEditorTools(searchOptions) : geminiTools(request.mode, searchOptions);
  } else {
    body.generationConfig = {
      temperature: 0.8,
      responseMimeType: "application/json"
    };
  }

  const modelName = request.config.model.trim().replace(/^models\//, "");
  const model = encodeURIComponent(modelName);
  const separator = baseUrl.includes("?") ? "&" : "?";
  const headers: Record<string, string> = {
    "Content-Type": "application/json"
  };
  // 服务端转发时额外携带 x-goog-api-key（浏览器直连只用 query key 避免触发严格代理 CORS header 拦截）
  if (typeof window === "undefined" && request.config.apiKey) {
    headers["x-goog-api-key"] = request.config.apiKey;
  }

  const encodedKey = encodeURIComponent(request.config.apiKey);

  return {
    url: `${baseUrl}/models/${model}:streamGenerateContent${separator}alt=sse&key=${encodedKey}`,
    fallbackUrl: `${baseUrl}/models/${model}:generateContent${separator}key=${encodedKey}`,
    init: {
      method: "POST",
      headers,
      body: JSON.stringify(body)
    },
    parser: parseGeminiResponse
  };
}

function parseOpenAiResponse(response: unknown, kind: CardKind): LlmTurnOrSearchResult {
  const choice = getPath<Record<string, unknown>>(response, ["choices", 0, "message"]);
  const toolCall = getPath<Record<string, unknown>>(choice, ["tool_calls", 0]);
  const functionCall = getPath<Record<string, unknown>>(toolCall, ["function"]);
  const thinking = extractReasoningText(choice);

  if (functionCall && typeof functionCall.name === "string") {
    const args = typeof functionCall.arguments === "string"
      ? parseLooseJson(functionCall.arguments)
      : functionCall.arguments;
    const parsed = parseToolResult(functionCall.name, args, kind);
    if (parsed) {
      return withThinking(parsed, thinking);
    }
  }

  const content = typeof choice?.content === "string" ? choice.content : "";
  return withThinking(parseFallbackJson(content, kind), thinking);
}

function parseAnthropicResponse(response: unknown, kind: CardKind): LlmTurnOrSearchResult {
  const content = getArray(getPath(response, ["content"]));
  const tool = content.find((item) => isRecord(item) && item.type === "tool_use");
  const thinking = content
    .filter((item) => isRecord(item) && item.type === "thinking")
    .map((item) => extractReasoningText(item))
    .filter((item): item is string => Boolean(item))
    .join("\n\n");

  if (isRecord(tool) && typeof tool.name === "string") {
    const parsed = parseToolResult(tool.name, tool.input, kind);
    if (parsed) {
      return withThinking(parsed, thinking);
    }
  }

  const text = content
    .filter((item) => isRecord(item) && item.type === "text" && typeof item.text === "string")
    .map((item) => String((item as { text: string }).text))
    .join("\n");

  return withThinking(parseFallbackJson(text, kind), thinking);
}

function parseGeminiResponse(response: unknown, kind: CardKind): LlmTurnOrSearchResult {
  const normalizedResponse = normalizeGeminiResponsePayload(response);
  const parts = getArray(getPath(normalizedResponse, ["candidates", 0, "content", "parts"]));
  const functionPart = parts.find((item) => isRecord(item) && isRecord(item.functionCall));
  const thinking = parts
    .filter((item) => isRecord(item) && item.thought === true && typeof item.text === "string")
    .map((item) => String((item as { text: string }).text))
    .join("\n\n");

  if (isRecord(functionPart) && isRecord(functionPart.functionCall)) {
    const call = functionPart.functionCall;
    if (typeof call.name === "string") {
      const args = typeof call.args === "string"
        ? parseLooseJson(call.args)
        : call.args;
      const parsed = parseToolResult(call.name, args, kind);
      if (parsed) {
        return withThinking(parsed, thinking);
      }
    }
  }

  const text = parts
    .filter((item) => isRecord(item) && item.thought !== true && typeof item.text === "string")
    .map((item) => String((item as { text: string }).text))
    .join("");

  if (!text.trim()) {
    const blockReason = getPath<string>(normalizedResponse, ["promptFeedback", "blockReason"]);
    const finishReason = getPath<string>(normalizedResponse, ["candidates", 0, "finishReason"]);
    if (blockReason) {
      throw new Error(`Gemini 响应被拦截（${blockReason}）。`);
    }
    if (finishReason && finishReason !== "STOP") {
      throw new Error(`Gemini 未返回有效内容（finishReason: ${finishReason}）。`);
    }
  }

  return withThinking(parseFallbackJson(text, kind), thinking);
}

function normalizeGeminiResponsePayload(response: unknown): unknown {
  if (typeof response === "string") {
    const chunks = parseGeminiSseChunks(response);
    if (chunks.length > 0) {
      return mergeGeminiChunks(chunks);
    }
    return response;
  }

  if (Array.isArray(response)) {
    const chunks = response.filter(isRecord);
    if (chunks.length > 0) {
      return mergeGeminiChunks(chunks);
    }
  }

  if (isRecord(response)) {
    const err = extractProviderError(response);
    if (err && !response.candidates) {
      throw new Error(err);
    }
  }

  return response;
}

function parseGeminiSseChunks(raw: string): Record<string, unknown>[] {
  const chunks: Record<string, unknown>[] = [];
  const blocks = raw.split(/\r?\n\r?\n/);

  for (const block of blocks) {
    const dataLines = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart());

    if (dataLines.length === 0) {
      continue;
    }

    const payload = dataLines.join("\n").trim();
    if (!payload || payload === "[DONE]") {
      continue;
    }

    try {
      const parsed = JSON.parse(payload);
      if (isRecord(parsed)) {
        chunks.push(parsed);
      }
    } catch {
      // Ignore malformed SSE keepalive/partial lines
    }
  }

  return chunks;
}

function mergeGeminiChunks(chunks: Record<string, unknown>[]): Record<string, unknown> {
  const mergedParts: Record<string, unknown>[] = [];
  let finishReason: string | undefined;
  let promptFeedback: unknown;

  for (const chunk of chunks) {
    const err = extractProviderError(chunk);
    if (err && !chunk.candidates) {
      throw new Error(err);
    }

    if (chunk.promptFeedback) {
      promptFeedback = chunk.promptFeedback;
    }

    const candidate = getPath<Record<string, unknown>>(chunk, ["candidates", 0]);
    if (candidate && typeof candidate.finishReason === "string") {
      finishReason = candidate.finishReason;
    }

    const parts = getArray(getPath(candidate, ["content", "parts"]));
    for (const part of parts) {
      if (!isRecord(part)) {
        continue;
      }

      if (typeof part.text === "string" && !isRecord(part.functionCall)) {
        const isThought = part.thought === true;
        const prev = mergedParts[mergedParts.length - 1];
        if (prev && typeof prev.text === "string" && !isRecord(prev.functionCall) && (prev.thought === true) === isThought) {
          prev.text = `${prev.text}${part.text}`;
          continue;
        }
      }

      mergedParts.push({ ...part });
    }
  }

  return {
    candidates: [
      {
        content: {
          parts: mergedParts
        },
        ...(finishReason ? { finishReason } : {})
      }
    ],
    ...(promptFeedback ? { promptFeedback } : {})
  };
}

function normalizeBaseUrl(url?: string): string {
  if (!url) {
    return "";
  }

  return url.trim().replace(/\/+$/, "");
}

export function normalizeGeminiBaseUrl(url?: string): string {
  const normalized = normalizeBaseUrl(url).replace(/\/models$/i, "");
  if (!normalized) {
    return "";
  }

  try {
    const parsed = new URL(normalized);
    const trimmedPath = parsed.pathname.replace(/\/+$/, "");
    if (!trimmedPath || trimmedPath === "/") {
      parsed.pathname = "/v1beta";
      return parsed.toString().replace(/\/+$/, "");
    }
    if (/\/models$/i.test(trimmedPath)) {
      const stripped = trimmedPath.replace(/\/models$/i, "");
      parsed.pathname = stripped || "/v1beta";
      return parsed.toString().replace(/\/+$/, "");
    }
    return normalized;
  } catch {
    return normalized;
  }
}

function extractProviderError(value: unknown): string | null {
  if (isRecord(value)) {
    if (typeof value.error === "string") {
      return value.error;
    }

    if (isRecord(value.error) && typeof value.error.message === "string") {
      return value.error.message;
    }

    if (typeof value.message === "string") {
      return value.message;
    }
  }

  return null;
}

function formatProviderErrorDetail(
  url: string,
  provider: LlmTurnRequest["config"]["provider"],
  response: Response,
  responseText: string,
  json: unknown,
  cause?: unknown
): string {
  const sections = [
    `Provider: ${provider}`,
    `Endpoint: ${redactSensitiveUrl(url)}`,
    `HTTP status: ${response.status} ${response.statusText || ""}`.trim()
  ];

  const causeText = formatUnknownError(cause);
  if (causeText) {
    sections.push(`Local error:\n${causeText}`);
  }

  if (responseText) {
    sections.push(`Raw response body:\n${responseText}`);
  }

  const parsedText = typeof json === "string" ? "" : safeStringify(json);
  if (parsedText && parsedText !== responseText) {
    sections.push(`Parsed response JSON:\n${parsedText}`);
  }

  return sections.join("\n\n");
}

function formatProviderRequestFailureDetail(
  url: string,
  provider: LlmTurnRequest["config"]["provider"],
  cause: unknown
): string {
  return [
    `Provider: ${provider}`,
    `Endpoint: ${redactSensitiveUrl(url)}`,
    `Network/local error:\n${formatUnknownError(cause) || "Unknown request failure."}`
  ].join("\n\n");
}

function redactSensitiveUrl(url: string): string {
  try {
    const parsed = new URL(url);
    for (const key of parsed.searchParams.keys()) {
      if (/key|token|secret|password/i.test(key)) {
        parsed.searchParams.set(key, "[redacted]");
      }
    }
    return parsed.toString();
  } catch {
    return url.replace(/([?&][^=]*(?:key|token|secret|password)[^=]*=)[^&\s]+/gi, "$1[redacted]");
  }
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function formatUnknownError(error: unknown): string {
  if (!error) {
    return "";
  }

  if (error instanceof Error) {
    return error.stack || error.message;
  }

  return typeof error === "string" ? error : safeStringify(error);
}

function getArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function getPath<T = unknown>(value: unknown, path: Array<string | number>): T | undefined {
  let current = value;

  for (const key of path) {
    if (typeof key === "number") {
      if (!Array.isArray(current)) {
        return undefined;
      }
      current = current[key];
      continue;
    }

    if (!isRecord(current)) {
      return undefined;
    }
    current = current[key];
  }

  return current as T | undefined;
}

function isHtmlResponse(response: Response, responseText: string): boolean {
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  if (contentType.includes("text/html")) {
    return true;
  }
  const head = responseText.trimStart().slice(0, 64).toLowerCase();
  return head.startsWith("<!doctype html") || head.startsWith("<html");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function withThinking(result: LlmTurnOrSearchResult, thinking?: string): LlmTurnOrSearchResult {
  const normalized = normalizeReasoningText(thinking);
  if (!normalized || result.action === "web_search" || result.action === "web_fetch" || result.thinking) {
    return result;
  }

  return {
    ...result,
    thinking: normalized
  };
}

function extractReasoningText(value: unknown): string | undefined {
  if (!isRecord(value)) {
    return normalizeReasoningText(value);
  }

  return normalizeReasoningText(
    value.thinking ??
    value.reasoning_content ??
    value.reasoning ??
    value.summary ??
    value.text
  );
}

function normalizeReasoningText(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed.slice(0, 4000) : undefined;
  }

  if (Array.isArray(value)) {
    const text = value
      .map((item) => extractReasoningText(item))
      .filter(Boolean)
      .join("\n\n");
    return normalizeReasoningText(text);
  }

  if (isRecord(value)) {
    return extractReasoningText(value);
  }

  return undefined;
}

export function makeLocalDraft(request: Pick<LlmTurnRequest, "kind" | "mode" | "prompt" | "answers" | "language">): LlmTurnResult {
  const title = request.prompt.split(/[\n，。,.]/).map((part) => part.trim()).find(Boolean);
  const card = normalizeCard({
    name: title ? title.slice(0, 24) : "未命名角色",
    description: request.prompt || "根据用户描述生成的卡片草稿。",
    personality: "请在预览中补充角色性格、口吻和行为习惯。",
    scenario: request.answers || "请在预览中补充场景、关系和当前冲突。",
    first_mes: localDraftFirstMessage(request.language),
    tags: ["draft"]
  }, "character");

  return {
    action: "submit_card",
    status: "draft",
    message: "未调用 LLM，已根据当前描述生成一个可编辑草稿。",
    card
  };
}

function localDraftFirstMessage(language: LlmTurnRequest["language"]): string {
  switch (language) {
    case "en-US":
      return "Hi, I have been waiting for you.";
    case "ja-JP":
      return "こんにちは、ずっとあなたを待っていました。";
    default:
      return "你好，我一直在等你。";
  }
}

export function unsupportedMediaWarning(provider: string, media: MediaAttachment[]): string | null {
  const videos = media.filter((item) => item.kind === "video");
  if (videos.length === 0) {
    return null;
  }

  if (!isGeminiProvider(provider)) {
    return "视频素材仅 Gemini / Gemini-Compatible 模式会发送给 LLM；当前 Provider 会忽略视频，只保留文字描述。";
  }

  const largeVideo = videos.find((item) => item.size > INLINE_VIDEO_WARN_BYTES);
  if (largeVideo) {
    return `视频「${largeVideo.name}」（${(largeVideo.size / 1024 / 1024).toFixed(1)}MB）经 base64 编码后可能超过部分 Gemini 端点的 20MB inlineData 限制或代理体积限制；建议开启浏览器直连或压缩后再试。`;
  }

  return null;
}
