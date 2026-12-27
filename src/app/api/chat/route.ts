import { authenticateRequest } from '@/lib/auth';
import { runGenieAgent, type ChatTurn } from '@/lib/agent';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * G1: Streaming Genie chat endpoint with real-time MCP tool-call trace over SSE.
 */
export async function POST(request: Request) {
  const auth = await authenticateRequest(request);
  if (!auth) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let messages: ChatTurn[] = [];
  try {
    const body = await request.json();
    messages = Array.isArray(body?.messages)
      ? body.messages
          .filter((m: { role?: string; content?: string }) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
          .slice(-20)
      : [];
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), { status: 400 });
  }

  if (messages.length === 0) {
    return new Response(JSON.stringify({ error: 'At least one message is required.' }), { status: 400 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      try {
        const result = await runGenieAgent(auth.user, messages, (ev) => {
          send(ev.type, ev.data);
        });
        send('done', {
          provider: result.provider,
          model: result.model,
          toolCount: result.toolTrace.length,
          estimatedCostUsd: result.estimatedCostUsd,
        });
      } catch (err) {
        send('error', {
          message: err instanceof Error ? err.message : 'Genie encountered an unexpected error.',
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
