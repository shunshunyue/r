import { Router, type Request, type Response, type IRouter } from "express";
import OpenAI from "openai";
import Anthropic from "@anthropic-ai/sdk";

const router: IRouter = Router();

const openaiClient = new OpenAI({
  baseURL: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL,
  apiKey: process.env.AI_INTEGRATIONS_OPENAI_API_KEY ?? "dummy",
});

const anthropicClient = new Anthropic({
  baseURL: process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL,
  apiKey: process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY ?? "dummy",
});

function verifyAuth(req: Request, res: Response): boolean {
  const proxyKey = process.env.PROXY_API_KEY;
  const auth = req.headers["authorization"];
  if (!auth || !proxyKey || auth !== `Bearer ${proxyKey}`) {
    res.status(401).json({ error: { message: "Unauthorized", type: "auth_error", code: 401 } });
    return false;
  }
  return true;
}

const OPENAI_MODELS = ["gpt-5.2", "gpt-5-mini", "gpt-5-nano", "o4-mini", "o3"];
const ANTHROPIC_MODELS = ["claude-opus-4-6", "claude-sonnet-4-6", "claude-haiku-4-5"];

/**
 * Anthropic (via Vertex) only accepts cache_control with {type: "ephemeral"}.
 * Strip any extra fields like `scope` from cache_control objects anywhere in the payload.
 */
function sanitizeCacheControl<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((v) => sanitizeCacheControl(v)) as unknown as T;
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(obj)) {
      if (key === "cache_control" && obj[key] !== null && typeof obj[key] === "object") {
        const cc = obj[key] as Record<string, unknown>;
        // Only keep the `type` field; strip `scope` and any other unknown fields
        result[key] = { type: cc["type"] };
      } else {
        result[key] = sanitizeCacheControl(obj[key]);
      }
    }
    return result as unknown as T;
  }
  return value;
}

/**
 * Strip thinking/redacted_thinking blocks from message content arrays.
 * These blocks have signatures that become invalid when round-tripped through a proxy.
 */
function stripThinkingBlocks(messages: Anthropic.Messages.MessageParam[]): Anthropic.Messages.MessageParam[] {
  return messages.map((msg) => {
    if (!Array.isArray(msg.content)) return msg;
    const filtered = (msg.content as Array<{ type: string }>).filter(
      (block) => block?.type !== "thinking" && block?.type !== "redacted_thinking"
    );
    // If filtering leaves an empty content array for an assistant message, convert to empty string
    if (filtered.length === 0 && msg.role === "assistant") {
      return { ...msg, content: "" };
    }
    return { ...msg, content: filtered };
  }) as Anthropic.Messages.MessageParam[];
}

// ========== GET /v1/models ==========
router.get("/models", (req: Request, res: Response) => {
  if (!verifyAuth(req, res)) return;
  const now = Math.floor(Date.now() / 1000);
  const models = [
    ...OPENAI_MODELS.map((id) => ({ id, object: "model", created: now, owned_by: "openai" })),
    ...ANTHROPIC_MODELS.map((id) => ({ id, object: "model", created: now, owned_by: "anthropic" })),
  ];
  res.json({ object: "list", data: models });
});

// ========== Tool conversion helpers ==========

type OpenAITool = {
  type: "function";
  function: { name: string; description?: string; parameters?: Record<string, unknown> };
};

type AnthropicTool = {
  name: string;
  description?: string;
  input_schema: Record<string, unknown>;
};

function openaiToolsToAnthropic(tools: OpenAITool[]): AnthropicTool[] {
  return tools.map((t) => ({
    name: t.function.name,
    description: t.function.description,
    input_schema: (t.function.parameters ?? { type: "object", properties: {} }) as Record<string, unknown>,
  }));
}

function openaiToolChoiceToAnthropic(
  toolChoice: unknown
): Anthropic.Messages.ToolChoice | undefined {
  if (!toolChoice) return undefined;
  if (toolChoice === "none") return { type: "auto" };
  if (toolChoice === "auto") return { type: "auto" };
  if (toolChoice === "required") return { type: "any" };
  if (typeof toolChoice === "object" && toolChoice !== null) {
    const tc = toolChoice as { type?: string; function?: { name?: string } };
    if (tc.type === "function" && tc.function?.name) {
      return { type: "tool", name: tc.function.name };
    }
  }
  return { type: "auto" };
}

type OpenAIMessage = {
  role: string;
  content: unknown;
  tool_calls?: Array<{ id: string; type: string; function: { name: string; arguments: string } }>;
  tool_call_id?: string;
  name?: string;
};

function openaiMessagesToAnthropic(
  messages: OpenAIMessage[]
): { system?: string; messages: Anthropic.Messages.MessageParam[] } {
  let system: string | undefined;
  const converted: Anthropic.Messages.MessageParam[] = [];

  for (const msg of messages) {
    if (msg.role === "system") {
      system = typeof msg.content === "string" ? msg.content : JSON.stringify(msg.content);
      continue;
    }
    if (msg.role === "tool") {
      const last = converted[converted.length - 1];
      const block: Anthropic.Messages.ToolResultBlockParam = {
        type: "tool_result",
        tool_use_id: msg.tool_call_id ?? "",
        content: typeof msg.content === "string" ? msg.content : JSON.stringify(msg.content),
      };
      if (last && last.role === "user" && Array.isArray(last.content)) {
        (last.content as Anthropic.Messages.ToolResultBlockParam[]).push(block);
      } else {
        converted.push({ role: "user", content: [block] });
      }
      continue;
    }
    if (msg.role === "assistant" && msg.tool_calls && msg.tool_calls.length > 0) {
      const content: Anthropic.Messages.ContentBlockParam[] = [];
      if (msg.content) {
        content.push({ type: "text", text: typeof msg.content === "string" ? msg.content : JSON.stringify(msg.content) });
      }
      for (const tc of msg.tool_calls) {
        let input: Record<string, unknown> = {};
        try { input = JSON.parse(tc.function.arguments); } catch { /* ignore */ }
        content.push({ type: "tool_use", id: tc.id, name: tc.function.name, input });
      }
      converted.push({ role: "assistant", content });
      continue;
    }
    const role = (msg.role === "assistant" ? "assistant" : "user") as "user" | "assistant";
    converted.push({ role, content: typeof msg.content === "string" ? msg.content : JSON.stringify(msg.content) });
  }

  return { system, messages: converted };
}

type AnthropicMessage = {
  id: string;
  model: string;
  content: Array<{
    type: string;
    text?: string;
    id?: string;
    name?: string;
    input?: unknown;
  }>;
  stop_reason: string | null;
  usage: { input_tokens: number; output_tokens: number };
};

function anthropicToOpenaiResponse(msg: AnthropicMessage): Record<string, unknown> {
  const toolCalls: Array<{ id: string; type: string; function: { name: string; arguments: string } }> = [];
  let text = "";

  for (const block of msg.content) {
    if (block.type === "text") text += block.text ?? "";
    if (block.type === "tool_use") {
      toolCalls.push({
        id: block.id ?? "",
        type: "function",
        function: { name: block.name ?? "", arguments: JSON.stringify(block.input ?? {}) },
      });
    }
  }

  const finishReason = msg.stop_reason === "tool_use" ? "tool_calls" : msg.stop_reason === "end_turn" ? "stop" : (msg.stop_reason ?? "stop");
  const messageObj: Record<string, unknown> = { role: "assistant", content: text || null };
  if (toolCalls.length > 0) {
    messageObj.tool_calls = toolCalls;
    messageObj.content = text || null;
  }

  return {
    id: msg.id,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model: msg.model,
    choices: [{ index: 0, message: messageObj, finish_reason: finishReason }],
    usage: { prompt_tokens: msg.usage.input_tokens, completion_tokens: msg.usage.output_tokens, total_tokens: msg.usage.input_tokens + msg.usage.output_tokens },
  };
}

// ========== POST /v1/chat/completions ==========
router.post("/chat/completions", async (req: Request, res: Response) => {
  if (!verifyAuth(req, res)) return;

  const body = req.body as {
    model: string;
    messages: OpenAIMessage[];
    stream?: boolean;
    tools?: OpenAITool[];
    tool_choice?: unknown;
    max_tokens?: number;
    max_completion_tokens?: number;
    temperature?: number;
    [key: string]: unknown;
  };

  const { model, messages, stream = false, tools, tool_choice, max_tokens, max_completion_tokens } = body;
  const isOpenAI = /^(gpt-|o\d)/.test(model);

  if (isOpenAI) {
    // ---- OpenAI path ----
    if (stream) {
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders();

      const keepalive = setInterval(() => { try { res.write(": keepalive\n\n"); } catch { /* ignore */ } }, 5000);
      req.on("close", () => clearInterval(keepalive));

      try {
        const params: OpenAI.Chat.ChatCompletionCreateParamsStreaming = {
          model,
          messages: messages as OpenAI.Chat.ChatCompletionMessageParam[],
          stream: true,
          ...(tools ? { tools: tools as OpenAI.Chat.ChatCompletionTool[] } : {}),
          ...(tool_choice !== undefined ? { tool_choice: tool_choice as OpenAI.Chat.ChatCompletionToolChoiceOption } : {}),
          ...(max_completion_tokens ? { max_completion_tokens } : max_tokens ? { max_completion_tokens: max_tokens } : {}),
        };
        const streamResp = await openaiClient.chat.completions.create(params);
        for await (const chunk of streamResp) {
          res.write(`data: ${JSON.stringify(chunk)}\n\n`);
          (res as unknown as { flush?: () => void }).flush?.();
        }
        res.write("data: [DONE]\n\n");
      } catch (err) {
        res.write(`data: ${JSON.stringify({ error: String(err) })}\n\n`);
      } finally {
        clearInterval(keepalive);
        res.end();
      }
    } else {
      try {
        const params: OpenAI.Chat.ChatCompletionCreateParamsNonStreaming = {
          model,
          messages: messages as OpenAI.Chat.ChatCompletionMessageParam[],
          stream: false,
          ...(tools ? { tools: tools as OpenAI.Chat.ChatCompletionTool[] } : {}),
          ...(tool_choice !== undefined ? { tool_choice: tool_choice as OpenAI.Chat.ChatCompletionToolChoiceOption } : {}),
          ...(max_completion_tokens ? { max_completion_tokens } : max_tokens ? { max_completion_tokens: max_tokens } : {}),
        };
        const result = await openaiClient.chat.completions.create(params);
        res.json(result);
      } catch (err: unknown) {
        const e = err as { status?: number; message?: string };
        res.status(e.status ?? 500).json({ error: { message: e.message ?? String(err), type: "api_error" } });
      }
    }
  } else {
    // ---- Anthropic path ----
    const { system, messages: anthropicMessages } = openaiMessagesToAnthropic(messages);
    const anthropicTools = tools ? openaiToolsToAnthropic(tools) : undefined;
    const anthropicToolChoice = tool_choice ? openaiToolChoiceToAnthropic(tool_choice) : undefined;
    const maxTokens = max_completion_tokens ?? max_tokens ?? 8192;
    const cleanMessages = stripThinkingBlocks(sanitizeCacheControl(anthropicMessages));
    const cleanSystem = system ? sanitizeCacheControl(system) : undefined;

    if (stream) {
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders();

      const keepalive = setInterval(() => { try { res.write(": keepalive\n\n"); } catch { /* ignore */ } }, 5000);
      req.on("close", () => clearInterval(keepalive));

      try {
        const streamResp = anthropicClient.messages.stream({
          model,
          messages: cleanMessages,
          max_tokens: maxTokens,
          ...(cleanSystem ? { system: cleanSystem } : {}),
          ...(anthropicTools ? { tools: anthropicTools as Anthropic.Messages.Tool[] } : {}),
          ...(anthropicToolChoice ? { tool_choice: anthropicToolChoice } : {}),
        });

        // Track for building tool_calls chunks
        const toolCallsMap: Map<string, { id: string; name: string; arguments: string }> = new Map();
        const responseId = `chatcmpl-${Date.now()}`;
        let textBuffer = "";

        for await (const event of streamResp) {
          const e = event as {
            type: string;
            index?: number;
            content_block?: { type: string; id?: string; name?: string };
            delta?: { type: string; text?: string; input_json?: string; stop_reason?: string };
            message?: { stop_reason?: string };
          };

          if (e.type === "content_block_start") {
            if (e.content_block?.type === "text") {
              // text block started
            } else if (e.content_block?.type === "tool_use" && e.content_block.id) {
              toolCallsMap.set(String(e.index ?? 0), { id: e.content_block.id, name: e.content_block.name ?? "", arguments: "" });
              const chunk = {
                id: responseId, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model,
                choices: [{ index: 0, delta: { tool_calls: [{ index: e.index ?? 0, id: e.content_block.id, type: "function", function: { name: e.content_block.name ?? "", arguments: "" } }] }, finish_reason: null }],
              };
              res.write(`data: ${JSON.stringify(chunk)}\n\n`);
              (res as unknown as { flush?: () => void }).flush?.();
            }
          } else if (e.type === "content_block_delta") {
            if (e.delta?.type === "text_delta" && e.delta.text) {
              textBuffer += e.delta.text;
              const chunk = {
                id: responseId, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model,
                choices: [{ index: 0, delta: { content: e.delta.text }, finish_reason: null }],
              };
              res.write(`data: ${JSON.stringify(chunk)}\n\n`);
              (res as unknown as { flush?: () => void }).flush?.();
            } else if (e.delta?.type === "input_json_delta" && e.delta.input_json) {
              const tc = toolCallsMap.get(String(e.index ?? 0));
              if (tc) tc.arguments += e.delta.input_json;
              const chunk = {
                id: responseId, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model,
                choices: [{ index: 0, delta: { tool_calls: [{ index: e.index ?? 0, function: { arguments: e.delta.input_json } }] }, finish_reason: null }],
              };
              res.write(`data: ${JSON.stringify(chunk)}\n\n`);
              (res as unknown as { flush?: () => void }).flush?.();
            }
          } else if (e.type === "message_delta") {
            const stopReason = e.delta?.stop_reason;
            const finishReason = stopReason === "tool_use" ? "tool_calls" : stopReason === "end_turn" ? "stop" : (stopReason ?? "stop");
            const chunk = {
              id: responseId, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model,
              choices: [{ index: 0, delta: {}, finish_reason: finishReason }],
            };
            res.write(`data: ${JSON.stringify(chunk)}\n\n`);
            (res as unknown as { flush?: () => void }).flush?.();
          }
        }
        res.write("data: [DONE]\n\n");
      } catch (err) {
        res.write(`data: ${JSON.stringify({ error: String(err) })}\n\n`);
      } finally {
        clearInterval(keepalive);
        res.end();
      }
    } else {
      try {
        const finalMsg = await anthropicClient.messages.stream({
          model,
          messages: cleanMessages,
          max_tokens: maxTokens,
          ...(cleanSystem ? { system: cleanSystem } : {}),
          ...(anthropicTools ? { tools: anthropicTools as Anthropic.Messages.Tool[] } : {}),
          ...(anthropicToolChoice ? { tool_choice: anthropicToolChoice } : {}),
        }).finalMessage();
        res.json(anthropicToOpenaiResponse(finalMsg as unknown as AnthropicMessage));
      } catch (err: unknown) {
        const e = err as { status?: number; message?: string };
        res.status(e.status ?? 500).json({ error: { message: e.message ?? String(err), type: "api_error" } });
      }
    }
  }
});

// ========== POST /v1/messages (Anthropic native API) ==========
const handleMessages = async (req: Request, res: Response) => {
  if (!verifyAuth(req, res)) return;

  const body = req.body as {
    model: string;
    messages: Array<{ role: string; content: unknown }>;
    system?: string;
    stream?: boolean;
    tools?: AnthropicTool[];
    tool_choice?: unknown;
    max_tokens?: number;
    [key: string]: unknown;
  };

  const { model, messages, system, stream = false, tools, tool_choice, max_tokens = 8192 } = body;
  const isClaudeModel = model.startsWith("claude-");

  if (isClaudeModel) {
    // ---- Direct Anthropic passthrough ----
    const cleanMsgs = stripThinkingBlocks(sanitizeCacheControl(messages as Anthropic.Messages.MessageParam[]));
    const cleanSys = system ? sanitizeCacheControl(system) : undefined;

    if (stream) {
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders();

      const keepalive = setInterval(() => { try { res.write(": keepalive\n\n"); } catch { /* ignore */ } }, 5000);
      req.on("close", () => clearInterval(keepalive));

      try {
        const streamResp = anthropicClient.messages.stream({
          model,
          messages: cleanMsgs,
          max_tokens,
          ...(cleanSys ? { system: cleanSys } : {}),
          ...(tools ? { tools: tools as Anthropic.Messages.Tool[] } : {}),
          ...(tool_choice ? { tool_choice: tool_choice as Anthropic.Messages.ToolChoice } : {}),
        });
        for await (const event of streamResp) {
          res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
          (res as unknown as { flush?: () => void }).flush?.();
        }
        res.write("event: message_stop\ndata: {\"type\":\"message_stop\"}\n\n");
      } catch (err) {
        res.write(`event: error\ndata: ${JSON.stringify({ error: String(err) })}\n\n`);
      } finally {
        clearInterval(keepalive);
        res.end();
      }
    } else {
      try {
        const msg = await anthropicClient.messages.stream({
          model,
          messages: cleanMsgs,
          max_tokens,
          ...(cleanSys ? { system: cleanSys } : {}),
          ...(tools ? { tools: tools as Anthropic.Messages.Tool[] } : {}),
          ...(tool_choice ? { tool_choice: tool_choice as Anthropic.Messages.ToolChoice } : {}),
        }).finalMessage();
        res.json(msg);
      } catch (err: unknown) {
        const e = err as { status?: number; message?: string };
        res.status(e.status ?? 500).json({ error: { message: e.message ?? String(err), type: "api_error" } });
      }
    }
  } else {
    // ---- OpenAI model via /v1/messages — convert to OpenAI then respond in Anthropic format ----
    // Convert Anthropic messages to OpenAI messages
    const openaiMessages: OpenAI.Chat.ChatCompletionMessageParam[] = [];
    if (system) openaiMessages.push({ role: "system", content: system });

    for (const msg of messages) {
      if (msg.role === "user") {
        if (Array.isArray(msg.content)) {
          const parts = msg.content as Array<{ type: string; tool_use_id?: string; content?: string; text?: string }>;
          const toolResults = parts.filter((p) => p.type === "tool_result");
          if (toolResults.length > 0) {
            for (const tr of toolResults) {
              openaiMessages.push({ role: "tool", tool_call_id: tr.tool_use_id ?? "", content: tr.content ?? "" });
            }
          } else {
            const text = parts.filter((p) => p.type === "text").map((p) => p.text ?? "").join("");
            openaiMessages.push({ role: "user", content: text });
          }
        } else {
          openaiMessages.push({ role: "user", content: msg.content as string });
        }
      } else if (msg.role === "assistant") {
        if (Array.isArray(msg.content)) {
          const parts = msg.content as Array<{ type: string; id?: string; name?: string; input?: unknown; text?: string }>;
          const toolUses = parts.filter((p) => p.type === "tool_use");
          const textBlocks = parts.filter((p) => p.type === "text");
          const text = textBlocks.map((p) => p.text ?? "").join("");
          if (toolUses.length > 0) {
            openaiMessages.push({
              role: "assistant",
              content: text || null,
              tool_calls: toolUses.map((tu) => ({
                id: tu.id ?? `call_${Date.now()}`,
                type: "function" as const,
                function: { name: tu.name ?? "", arguments: JSON.stringify(tu.input ?? {}) },
              })),
            });
          } else {
            openaiMessages.push({ role: "assistant", content: text });
          }
        } else {
          openaiMessages.push({ role: "assistant", content: msg.content as string });
        }
      }
    }

    // Convert tools from Anthropic format to OpenAI
    const openaiTools = tools?.map((t) => ({
      type: "function" as const,
      function: { name: t.name, description: t.description, parameters: t.input_schema },
    }));

    // Convert tool_choice
    let openaiToolChoice: OpenAI.Chat.ChatCompletionToolChoiceOption | undefined;
    if (tool_choice) {
      const tc = tool_choice as { type?: string; name?: string };
      if (tc.type === "auto") openaiToolChoice = "auto";
      else if (tc.type === "any") openaiToolChoice = "required";
      else if (tc.type === "tool" && tc.name) openaiToolChoice = { type: "function", function: { name: tc.name } };
    }

    if (stream) {
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders();

      const keepalive = setInterval(() => { try { res.write(": keepalive\n\n"); } catch { /* ignore */ } }, 5000);
      req.on("close", () => clearInterval(keepalive));

      try {
        const msgId = `msg_${Date.now()}`;
        // Send message_start
        res.write(`event: message_start\ndata: ${JSON.stringify({ type: "message_start", message: { id: msgId, type: "message", role: "assistant", content: [], model, stop_reason: null, stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } } })}\n\n`);
        res.write(`event: content_block_start\ndata: ${JSON.stringify({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } })}\n\n`);
        res.write(`event: ping\ndata: ${JSON.stringify({ type: "ping" })}\n\n`);

        const streamParams: OpenAI.Chat.ChatCompletionCreateParamsStreaming = {
          model,
          messages: openaiMessages,
          stream: true,
          ...(openaiTools && openaiTools.length > 0 ? { tools: openaiTools } : {}),
          ...(openaiToolChoice ? { tool_choice: openaiToolChoice } : {}),
          max_completion_tokens: max_tokens,
        };
        const openaiStream = await openaiClient.chat.completions.create(streamParams);

        let textIndex = 0;
        const toolBlocks: Map<number, { id: string; name: string; arguments: string }> = new Map();
        let outputTokens = 0;

        for await (const chunk of openaiStream) {
          const choice = chunk.choices[0];
          if (!choice) continue;
          const delta = choice.delta;
          outputTokens++;

          if (delta.content) {
            res.write(`event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index: textIndex, delta: { type: "text_delta", text: delta.content } })}\n\n`);
            (res as unknown as { flush?: () => void }).flush?.();
          }

          if (delta.tool_calls) {
            for (const tc of delta.tool_calls) {
              const idx = tc.index ?? 0;
              if (!toolBlocks.has(idx)) {
                const blockIndex = idx + 1;
                res.write(`event: content_block_stop\ndata: ${JSON.stringify({ type: "content_block_stop", index: textIndex })}\n\n`);
                res.write(`event: content_block_start\ndata: ${JSON.stringify({ type: "content_block_start", index: blockIndex, content_block: { type: "tool_use", id: tc.id ?? `toolu_${idx}`, name: tc.function?.name ?? "", input: {} } })}\n\n`);
                toolBlocks.set(idx, { id: tc.id ?? `toolu_${idx}`, name: tc.function?.name ?? "", arguments: "" });
                (res as unknown as { flush?: () => void }).flush?.();
              }
              if (tc.function?.arguments) {
                const tb = toolBlocks.get(idx);
                if (tb) tb.arguments += tc.function.arguments;
                const blockIndex = idx + 1;
                res.write(`event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index: blockIndex, delta: { type: "input_json_delta", partial_json: tc.function.arguments } })}\n\n`);
                (res as unknown as { flush?: () => void }).flush?.();
              }
            }
          }

          if (choice.finish_reason) {
            const stopReason = choice.finish_reason === "tool_calls" ? "tool_use" : "end_turn";
            const lastBlockIndex = toolBlocks.size > 0 ? toolBlocks.size : textIndex;
            res.write(`event: content_block_stop\ndata: ${JSON.stringify({ type: "content_block_stop", index: lastBlockIndex })}\n\n`);
            res.write(`event: message_delta\ndata: ${JSON.stringify({ type: "message_delta", delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: outputTokens } })}\n\n`);
          }
        }
        res.write(`event: message_stop\ndata: ${JSON.stringify({ type: "message_stop" })}\n\n`);
      } catch (err) {
        res.write(`event: error\ndata: ${JSON.stringify({ error: String(err) })}\n\n`);
      } finally {
        clearInterval(keepalive);
        res.end();
      }
    } else {
      try {
        const result = await openaiClient.chat.completions.create({
          model,
          messages: openaiMessages,
          stream: false,
          ...(openaiTools && openaiTools.length > 0 ? { tools: openaiTools } : {}),
          ...(openaiToolChoice ? { tool_choice: openaiToolChoice } : {}),
          max_completion_tokens: max_tokens,
        });

        const choice = result.choices[0];
        const content: Array<{ type: string; text?: string; id?: string; name?: string; input?: unknown }> = [];

        if (choice?.message?.content) {
          content.push({ type: "text", text: choice.message.content });
        }
        if (choice?.message?.tool_calls) {
          for (const tc of choice.message.tool_calls) {
            let input: unknown = {};
            try { input = JSON.parse(tc.function.arguments); } catch { /* ignore */ }
            content.push({ type: "tool_use", id: tc.id, name: tc.function.name, input });
          }
        }

        const stopReason = choice?.finish_reason === "tool_calls" ? "tool_use" : "end_turn";
        res.json({
          id: result.id,
          type: "message",
          role: "assistant",
          model,
          content,
          stop_reason: stopReason,
          stop_sequence: null,
          usage: { input_tokens: result.usage?.prompt_tokens ?? 0, output_tokens: result.usage?.completion_tokens ?? 0 },
        });
      } catch (err: unknown) {
        const e = err as { status?: number; message?: string };
        res.status(e.status ?? 500).json({ error: { message: e.message ?? String(err), type: "api_error" } });
      }
    }
  }
};

// GET /v1/messages — return 405 so health checks don't 404
router.get("/messages", (_req: Request, res: Response) => {
  res.status(405).json({ error: { message: "Method Not Allowed. Use POST /v1/messages", type: "invalid_request_error" } });
});

router.post("/messages", handleMessages);

// Alias for Replit check system which doubles the path: POST /v1/messages/v1/messages
router.post("/messages/v1/messages", handleMessages);

export default router;
