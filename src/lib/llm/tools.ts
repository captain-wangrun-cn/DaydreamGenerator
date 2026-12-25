import { cardJsonSchemaDescription } from "@/lib/llm/prompt";
import type { CardMode } from "@/lib/llm/types";

export type ToolFilterOptions = {
  disableSearch?: boolean;
  disableWebSearch?: boolean;
};

function filterToolByName(name: string, options?: ToolFilterOptions): boolean {
  if (options?.disableSearch && (name === "web_search" || name === "web_fetch")) {
    return false;
  }
  if (options?.disableWebSearch && name === "web_search") {
    return false;
  }
  return true;
}

export function openAiTools(mode?: CardMode, options?: ToolFilterOptions) {
  return [
    {
      type: "function",
      function: {
        name: "web_search",
        description: "Search the web for information about a character, franchise, scenario, cultural reference, quotes, voice lines, catchphrases, or speaking style to improve card accuracy. Use when the user's description references a specific real/searchable character, work, public figure, or event you want to verify.",
        parameters: webSearchParameters()
      }
    },
    {
      type: "function",
      function: {
        name: "web_fetch",
        description: "Fetch and read the content of a specific URL as markdown text. Use after web_search to read detailed wiki pages, quote pages, or character profiles. Returns up to 2000 characters of page content.",
        parameters: webFetchParameters()
      }
    },
    {
      type: "function",
      function: {
        name: "ask_user",
        description: "Ask the user 1 to 5 concrete follow-up questions with at least 3 selectable options before making the card.",
        parameters: askUserParameters()
      }
    },
    {
      type: "function",
      function: {
        name: "submit_card",
        description: "Submit a draft or final SillyTavern Character Card V2.",
        parameters: submitCardParameters(mode)
      }
    }
  ].filter((tool) => filterToolByName(tool.function.name, options));
}

export function anthropicTools(mode?: CardMode, options?: ToolFilterOptions) {
  return [
    {
      name: "web_search",
      description: "Search the web for information about a character, franchise, scenario, cultural reference, quotes, voice lines, catchphrases, or speaking style to improve card accuracy.",
      input_schema: webSearchParameters()
    },
    {
      name: "web_fetch",
      description: "Fetch and read the content of a specific URL as markdown text. Use after web_search to read detailed wiki pages, quote pages, or character profiles. Returns up to 2000 characters of page content.",
      input_schema: webFetchParameters()
    },
    {
      name: "ask_user",
      description: "Ask the user 1 to 5 concrete follow-up questions with at least 3 selectable options before making the card.",
      input_schema: askUserParameters()
    },
    {
      name: "submit_card",
      description: "Submit a draft or final SillyTavern Character Card V2.",
      input_schema: submitCardParameters(mode)
    }
  ].filter((tool) => filterToolByName(tool.name, options));
}

export function geminiTools(mode?: CardMode, options?: ToolFilterOptions) {
  return [
    {
      functionDeclarations: [
        {
          name: "web_search",
          description: "Search the web for information about a character, franchise, scenario, cultural reference, quotes, voice lines, catchphrases, or speaking style to improve card accuracy.",
          parameters: toGeminiSchema(webSearchParameters())
        },
        {
          name: "web_fetch",
          description: "Fetch and read the content of a specific URL as markdown text. Use after web_search to read detailed wiki pages, quote pages, or character profiles. Returns up to 2000 characters of page content.",
          parameters: toGeminiSchema(webFetchParameters())
        },
        {
          name: "ask_user",
          description: "Ask the user 1 to 5 concrete follow-up questions with at least 3 selectable options before making the card.",
          parameters: toGeminiSchema(askUserParameters())
        },
        {
          name: "submit_card",
          description: "Submit a draft or final SillyTavern Character Card V2.",
          parameters: toGeminiSchema(submitCardParameters(mode))
        }
      ].filter((tool) => filterToolByName(tool.name, options))
    }
  ];
}

/**
 * Gemini REST API `functionDeclarations[].parameters` uses an OpenAPI 3.0 Schema
 * subset and rejects JSON Schema fields like `additionalProperties` and `const`,
 * as well as `object` types with empty/missing `properties`.
 */
export function toGeminiSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(schema)) {
    if (key === "additionalProperties" || key === "$schema" || key === "$defs") {
      continue;
    }

    if (key === "const") {
      if (value !== undefined) {
        result.enum = [value];
      }
      continue;
    }

    if (key === "properties" && isSchemaRecord(value)) {
      const sanitizedProps: Record<string, unknown> = {};
      for (const [propName, propSchema] of Object.entries(value)) {
        if (!isSchemaRecord(propSchema)) {
          continue;
        }
        const sanitized = toGeminiSchema(propSchema);
        // Gemini rejects OBJECT schemas without non-empty properties
        if (sanitized.type === "object" && (!isSchemaRecord(sanitized.properties) || Object.keys(sanitized.properties).length === 0)) {
          continue;
        }
        sanitizedProps[propName] = sanitized;
      }
      result.properties = sanitizedProps;
      continue;
    }

    if (key === "items" && isSchemaRecord(value)) {
      result.items = toGeminiSchema(value);
      continue;
    }

    result[key] = value;
  }

  if (Array.isArray(result.required) && isSchemaRecord(result.properties)) {
    const validKeys = new Set(Object.keys(result.properties));
    result.required = result.required.filter((name): name is string => typeof name === "string" && validKeys.has(name));
  }

  return result;
}

function isSchemaRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function webSearchParameters() {
  return {
    type: "object",
    additionalProperties: false,
    properties: {
      query: {
        type: "string",
        description: "A concise search query to find relevant information."
      }
    },
    required: ["query"]
  };
}

function webFetchParameters() {
  return {
    type: "object",
    additionalProperties: false,
    properties: {
      url: {
        type: "string",
        description: "A full URL to fetch and read the page content as markdown."
      }
    },
    required: ["url"]
  };
}

function askUserParameters() {
  return {
    type: "object",
    additionalProperties: false,
    properties: {
      message: {
        type: "string",
        description: "Short explanation for why these questions matter."
      },
      thinking: {
        type: "string",
        description: "A concise, user-safe summary of your reasoning, visual observations, search findings, and tradeoffs. Do not include hidden chain-of-thought."
      },
      questions: questionArrayParameters()
    },
    required: ["questions"]
  };
}

function questionArrayParameters() {
  return {
    type: "array",
    minItems: 1,
    maxItems: 5,
    items: {
      type: "object",
      additionalProperties: false,
      properties: {
        question: {
          type: "string",
          description: "A short, concrete question that materially changes the roleplay card."
        },
        multiSelect: {
          type: "boolean",
          description: "Set to true if the user may pick more than one option for this question."
        },
        options: {
          type: "array",
          minItems: 3,
          maxItems: 5,
          items: {
            type: "object",
            additionalProperties: false,
            properties: {
              label: {
                type: "string",
                description: "A short selectable answer."
              },
              description: {
                type: "string",
                description: "One short sentence explaining this choice."
              }
            },
            required: ["label"]
          }
        }
      },
      required: ["question", "options"]
    }
  };
}

function submitCardParameters(mode?: CardMode) {
  return {
    type: "object",
    additionalProperties: false,
    properties: {
      status: {
        type: "string",
        enum: ["draft", "final"]
      },
      message: {
        type: "string"
      },
      thinking: {
        type: "string",
        description: "A concise, user-safe summary of what you inferred and why this card shape fits. Do not include hidden chain-of-thought."
      },
      card: cardJsonSchemaDescription(mode)
    },
    required: ["status", "card"]
  };
}

export function openAiEditorTools(options?: ToolFilterOptions) {
  return openAiTools(undefined, options).filter((tool) => tool.function.name !== "ask_user");
}

export function anthropicEditorTools(options?: ToolFilterOptions) {
  return anthropicTools(undefined, options).filter((tool) => tool.name !== "ask_user");
}

export function geminiEditorTools(options?: ToolFilterOptions) {
  return geminiTools(undefined, options).map((group) => ({
    functionDeclarations: group.functionDeclarations.filter((tool) => tool.name !== "ask_user")
  }));
}
