import { NextResponse } from "next/server";
import { normalizeGeminiBaseUrl } from "@/lib/llm/providers";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = await request.json() as Record<string, unknown>;
    const provider = String(body.provider ?? "");
    const apiKey = String(body.apiKey ?? "").trim();
    const baseUrl = typeof body.baseUrl === "string" ? body.baseUrl.trim() : "";

    if (!apiKey) {
      return NextResponse.json({ error: "API key is required." }, { status: 400 });
    }

    const isOpenAiFamily = provider === "openai" || provider === "openai-compatible";
    const isGeminiFamily = provider === "gemini" || provider === "gemini-compatible";

    if (!isOpenAiFamily && !isGeminiFamily) {
      return NextResponse.json(
        { error: "Model listing is only supported for OpenAI, Gemini, and compatible providers." },
        { status: 400 }
      );
    }

    let modelsUrl: string;
    let headers: Record<string, string>;

    if (isGeminiFamily) {
      const resolvedBase = normalizeGeminiBaseUrl(
        provider === "gemini"
          ? (baseUrl || "https://generativelanguage.googleapis.com/v1beta")
          : baseUrl
      );

      if (!resolvedBase) {
        return NextResponse.json({ error: "Gemini-compatible providers need a base URL." }, { status: 400 });
      }

      const separator = resolvedBase.includes("?") ? "&" : "?";
      modelsUrl = `${resolvedBase}/models${separator}key=${encodeURIComponent(apiKey)}`;
      headers = {
        "x-goog-api-key": apiKey,
        "Content-Type": "application/json"
      };
    } else {
      const resolvedBase = (
        provider === "openai"
          ? (baseUrl || "https://api.openai.com/v1")
          : baseUrl
      ).replace(/\/+$/, "");

      if (!resolvedBase) {
        return NextResponse.json({ error: "OpenAI-compatible providers need a base URL." }, { status: 400 });
      }

      modelsUrl = `${resolvedBase}/models`;
      headers = {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      };
    }

    const response = await fetch(modelsUrl, {
      headers,
      signal: AbortSignal.timeout(15000)
    });

    if (!response.ok) {
      const text = await response.text().catch(() => "");
      return NextResponse.json(
        { error: `Failed to fetch models: ${response.status} ${response.statusText}`, detail: text },
        { status: 502 }
      );
    }

    const data = await response.json() as Record<string, unknown>;
    const models = isGeminiFamily ? extractGeminiModelIds(data) : extractModelIds(data);

    return NextResponse.json({ models });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error fetching models.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

function extractGeminiModelIds(data: Record<string, unknown>): string[] {
  if (Array.isArray(data.models)) {
    return data.models
      .map((item: unknown) => {
        if (typeof item !== "object" || item === null) {
          return null;
        }
        const record = item as Record<string, unknown>;
        const methods = record.supportedGenerationMethods;
        if (Array.isArray(methods) && !methods.includes("generateContent")) {
          return null;
        }
        const rawName = typeof record.name === "string"
          ? record.name
          : typeof record.id === "string"
            ? record.id
            : "";
        return rawName ? rawName.replace(/^models\//, "") : null;
      })
      .filter((id): id is string => Boolean(id))
      .sort();
  }

  return extractModelIds(data);
}

function extractModelIds(data: Record<string, unknown>): string[] {
  if (!Array.isArray(data.data)) {
    return [];
  }

  return data.data
    .map((item: unknown) => {
      if (typeof item === "object" && item !== null && typeof (item as Record<string, unknown>).id === "string") {
        return (item as Record<string, unknown>).id as string;
      }
      return null;
    })
    .filter((id): id is string => Boolean(id))
    .sort();
}
