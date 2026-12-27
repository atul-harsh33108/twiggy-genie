import { authenticateRequest } from '@/lib/auth';
import { trackOrder } from '@/lib/commerce';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * G3: Live Order Tracking pushed into the chat via SSE.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await authenticateRequest(request);
  if (!auth) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const { id } = await context.params;
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      let lastStatus = '';
      // Stream updates for up to ~50s (serverless safe); client auto-reconnects if still active
      for (let tick = 0; tick < 25; tick++) {
        if (request.signal.aborted) break;
        try {
          const order = await trackOrder(auth.user, { order_id: id });
          if (order.status !== lastStatus || tick === 0) {
            lastStatus = order.status;
            send('status', order);
          }
          if (order.status === 'DELIVERED' || order.status === 'CANCELLED') {
            send('done', order);
            break;
          }
        } catch (err) {
          send('error', { message: err instanceof Error ? err.message : 'Tracking error' });
          break;
        }
        await new Promise((r) => setTimeout(r, 2000));
      }
      controller.close();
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
