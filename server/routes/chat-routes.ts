// MODIFIED from databricks/app-templates rag-chat (DB license, see LICENSE-DATABRICKS).
// Changes (Dec 2026): retrieval over kb.note_chunks with version precedence and a
// similarity floor, cited answers, "insufficient evidence" short-circuit, and
// generation through workspace /serving-endpoints instead of the AI Gateway.
import { createOpenAI } from '@ai-sdk/openai';
import { streamText, createUIMessageStream, pipeUIMessageStreamToResponse } from 'ai';
import { Config } from '@databricks/sdk-experimental';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { getChatForUser, appendMessage } from '../lib/chat-store';
import { authenticateUser } from '../lib/auth';
import type { AppKitWithLakebase } from '../lib/kb-store';
import { retrieve, buildContext, SYSTEM_PROMPT, INSUFFICIENT } from '../lib/retrieval';

const MAX_HISTORY_MESSAGES = 20;
const MAX_TEXT_LENGTH = 20000;

const ChatRequest = z.object({
  chatId: z.guid(),
  messages: z
    .array(
      z.looseObject({
        role: z.enum(['user', 'assistant']),
        parts: z.array(z.looseObject({ type: z.string().max(100), text: z.string().optional() })).max(100),
      })
    )
    .min(1),
});

let cachedConfig: Config | null = null;
async function getConfig() {
  if (!cachedConfig) {
    cachedConfig = process.env.DATABRICKS_CONFIG_PROFILE
      ? new Config({ profile: process.env.DATABRICKS_CONFIG_PROFILE })
      : new Config({});
    await cachedConfig.ensureResolved();
  }
  return cachedConfig;
}

async function getDatabricksToken() {
  if (process.env.DATABRICKS_TOKEN) return process.env.DATABRICKS_TOKEN;
  const config = await getConfig();
  const headers = new Headers();
  await config.authenticate(headers);
  const authHeader = headers.get('Authorization');
  if (!authHeader) throw new Error('Failed to get a Databricks token.');
  return authHeader.replace('Bearer ', '');
}

async function servingBaseUrl() {
  const config = await getConfig();
  const raw = config.host || process.env.DATABRICKS_HOST || '';
  const host = raw.startsWith('http') ? raw : `https://${raw}`;
  return `${host.replace(/\/$/, '')}/serving-endpoints`;
}

export async function getModel() {
  const databricks = createOpenAI({ baseURL: await servingBaseUrl(), apiKey: await getDatabricksToken() });
  const endpoint = process.env.DATABRICKS_ENDPOINT || 'databricks-meta-llama-3-3-70b-instruct';
  return databricks.chat(endpoint);
}

export function setupChatRoutes(appkit: AppKitWithLakebase) {
  appkit.server.extend((app) => {
    app.post('/api/chat', async (req, res) => {
      const userId = authenticateUser(req, res);
      if (!userId) return;

      const parsed = ChatRequest.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid chat request' });
        return;
      }
      const { chatId } = parsed.data;
      const coreMessages = parsed.data.messages.slice(-MAX_HISTORY_MESSAGES).map((m) => ({
        role: m.role,
        content: m.parts
          .filter((p) => p.type === 'text')
          .map((p) => (p.text ?? '').slice(0, MAX_TEXT_LENGTH))
          .join(''),
      }));
      const lastUserMsg = coreMessages.filter((m) => m.role === 'user').pop();
      if (!lastUserMsg || !lastUserMsg.content.trim()) {
        res.status(400).json({ error: 'Empty question' });
        return;
      }

      try {
        const chat = await getChatForUser(appkit, chatId, userId);
        if (!chat) {
          res.status(404).json({ error: 'Chat not found' });
          return;
        }
        await appendMessage(appkit, { chatId, userId, role: 'user', content: lastUserMsg.content });

        const { sources, usableCount } = await retrieve(appkit, lastUserMsg.content);

        if (usableCount === 0) {
          const stream = createUIMessageStream({
            execute: async ({ writer }) => {
              writer.write({ type: 'data-sources', data: sources, transient: false });
              const id = randomUUID();
              writer.write({ type: 'text-start', id });
              writer.write({ type: 'text-delta', id, delta: INSUFFICIENT });
              writer.write({ type: 'text-end', id });
              await appendMessage(appkit, { chatId, userId, role: 'assistant', content: INSUFFICIENT });
            },
          });
          pipeUIMessageStreamToResponse({ stream, response: res });
          return;
        }

        const model = await getModel();
        const augmented = [
          { role: 'system' as const, content: `${SYSTEM_PROMPT}\n\nSOURCES:\n\n${buildContext(sources)}` },
          ...coreMessages,
        ];

        const stream = createUIMessageStream({
          execute: ({ writer }) => {
            writer.write({ type: 'data-sources', data: sources, transient: false });
            const result = streamText({
              model,
              messages: augmented,
              maxOutputTokens: 800,
              temperature: 0.1,
              onFinish: async ({ text }) => {
                await appendMessage(appkit, { chatId, userId, role: 'assistant', content: text });
              },
            });
            writer.merge(result.toUIMessageStream());
          },
          onError: (e) => {
            console.error('[chat] stream', (e as Error).message);
            return 'The assistant is unavailable right now. Please try again.';
          },
        });
        pipeUIMessageStreamToResponse({ stream, response: res });
      } catch (err) {
        console.error('[chat]', (err as Error).message);
        if (!res.headersSent) res.status(502).json({ error: 'Chat request failed' });
      }
    });
  });
}
