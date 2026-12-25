import { NextResponse } from "next/server";
import { z } from "zod";
import { cardKindSchema, characterCardV2Schema } from "@/lib/card-schema";
import { LlmRequestError, sendLlmTurn } from "@/lib/llm/providers";
import type { LlmProgressEvent, LlmTurnRequest, LlmTurnResult, WebSearchResultItem } from "@/lib/llm/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const SERVER_SOFT_DEADLINE_MS = 260_000;
const SSE_HEARTBEAT_INTERVAL_MS = 10_000;

const requestSchema = z.object({
  config: z.object({
    provider: z.enum(["openai", "gemini", "gemini-compatible", "anthropic", "openai-compatible", "wris"]),
    // wris 账户通道不需要 Key（走 api.wris.me 中转，服务端注入会话 Cookie）
    apiKey: z.string().default(""),
    model: z.string().min(1),
    baseUrl: z.string().optional(),
    remember: z.boolean().optional(),
    useTools: z.boolean().optional(),
    directPreferred: z.boolean().optional(),
    tavilyKey: z.string().optional()
  }),
  kind: cardKindSchema,
  mode: z.enum(["normal", "story"]).default("normal"),
  prompt: z.string().default(""),
  language: z.enum(["zh-CN", "en-US", "ja-JP"]).default("zh-CN"),
  answers: z.string().default(""),
  messages: z.array(z.object({
    role: z.enum(["user", "assistant", "system"]),
    content: z.string()
  })).default([]),
  media: z.array(z.object({
    id: z.string(),
    name: z.string(),
    mimeType: z.string(),
    kind: z.enum(["image", "video", "text"]),
    dataUrl: z.string(),
    size: z.number(),
    useAsAvatar: z.boolean().optional()
  })).default([]),
  currentCard: characterCardV2Schema.optional(),
  skipInterview: z.boolean().optional().default(false)
});

export async function POST(request: Request) {
  try {
    const body = requestSchema.parse(await request.json()) as unknown as LlmTurnRequest;

    if (body.config.provider !== "wris" && !body.config.apiKey.trim()) {
      return NextResponse.json({ error: "请先填写 API Key。", detail: "缺少 apiKey。" }, { status: 400 });
    }

    // wris 账户通道：把请求里的 .wris.me 会话 Cookie 透传给 api.wris.me 中转做鉴权/配额
    const wrisCookie = body.config.provider === "wris" ? request.headers.get("cookie") : null;
    const disableWebSearch = !hasServerSearchKey(body.config.tavilyKey);

    if (request.headers.get("accept")?.includes("text/event-stream")) {
      return streamLlmTurn(body, wrisCookie, disableWebSearch, request.signal);
    }

    const result = await sendLlmTurn(body, undefined, {
      search: serverSearch,
      fetch: serverFetch,
      wrisCookie,
      disableWebSearch,
      signal: request.signal
    });
    return NextResponse.json(result);
  } catch (error) {
    const { message, detail } = formatLlmProxyError(error);
    return NextResponse.json(
      { error: message, detail },
      { status: message.startsWith("LLM request failed:") ? 502 : 400 }
    );
  }
}

function streamLlmTurn(
  body: LlmTurnRequest,
  wrisCookie: string | null,
  disableWebSearch: boolean,
  requestSignal?: AbortSignal
): Response {
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const deadlineController = new AbortController();
      let hitDeadline = false;

      const onRequestAbort = () => {
        deadlineController.abort(requestSignal?.reason);
      };
      if (requestSignal) {
        if (requestSignal.aborted) {
          deadlineController.abort(requestSignal.reason);
        } else {
          requestSignal.addEventListener("abort", onRequestAbort, { once: true });
        }
      }

      const safeEnqueue = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true;
        }
      };

      const send = (event: "progress" | "result" | "error", data: LlmProgressEvent | LlmTurnResult | { error: string; detail?: string }) => {
        safeEnqueue(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      const heartbeat = setInterval(() => {
        safeEnqueue(": ping\n\n");
      }, SSE_HEARTBEAT_INTERVAL_MS);

      const deadlineTimer = setTimeout(() => {
        hitDeadline = true;
        deadlineController.abort();
      }, SERVER_SOFT_DEADLINE_MS);

      try {
        const result = await sendLlmTurn(body, (event) => send("progress", event), {
          search: serverSearch,
          fetch: serverFetch,
          wrisCookie,
          disableWebSearch,
          signal: deadlineController.signal
        });
        send("result", result);
      } catch (error) {
        if (hitDeadline) {
          send("error", {
            error: "上游模型响应超时（超过 260 秒）。建议开启「浏览器直连优先」、压缩视频或更换更快的模型重试。",
            detail: "Vercel 代理在达到硬超时前主动中止了等待，避免连接静默断开。"
          });
        } else {
          const { message, detail } = formatLlmProxyError(error);
          send("error", { error: message, detail });
        }
      } finally {
        clearInterval(heartbeat);
        clearTimeout(deadlineTimer);
        requestSignal?.removeEventListener("abort", onRequestAbort);
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            // Stream already closed
          }
        }
      }
    }
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no"
    }
  });
}

function formatLlmProxyError(error: unknown): { message: string; detail: string } {
  if (error instanceof LlmRequestError) {
    return {
      message: error.message,
      detail: error.detail || error.stack || error.message
    };
  }

  if (error instanceof Error) {
    return {
      message: error.message,
      detail: error.stack || error.message
    };
  }

  return {
    message: "Unknown LLM proxy error.",
    detail: String(error)
  };
}

function hasServerSearchKey(clientKey?: string): boolean {
  return Boolean((process.env.TAVILY_API_KEY || clientKey || "").trim());
}

async function serverSearch(query: string, clientKey?: string): Promise<WebSearchResultItem[]> {
  const apiKey = (process.env.TAVILY_API_KEY || clientKey || "").trim();
  if (!apiKey) {
    throw new Error("未配置 Tavily API Key，网络搜索当前不可用。");
  }

  try {
    const response = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: apiKey,
        query,
        search_depth: "basic",
        max_results: 5,
        include_answer: false
      }),
      signal: AbortSignal.timeout(15000)
    });

    if (!response.ok) {
      return [];
    }

    const data = await response.json();
    return ((data as { results?: WebSearchResultItem[] }).results ?? []).slice(0, 5).map((item) => ({
      title: item.title || "",
      url: item.url || "",
      content: (item.content || "").slice(0, 500)
    }));
  } catch {
    return [];
  }
}

async function serverFetch(url: string): Promise<string> {
  try {
    const jinaUrl = `https://r.jina.ai/${url}`;
    const headers: Record<string, string> = {
      Accept: "text/markdown"
    };

    const jinaKey = process.env.JINA_API_KEY;
    if (jinaKey) {
      headers["Authorization"] = `Bearer ${jinaKey}`;
    }

    const response = await fetch(jinaUrl, {
      headers,
      signal: AbortSignal.timeout(15000)
    });

    if (!response.ok) {
      return "";
    }

    const text = await response.text();
    return text.slice(0, 2000);
  } catch {
    return "";
  }
}
