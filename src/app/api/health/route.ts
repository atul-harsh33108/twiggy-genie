import { NextResponse } from 'next/server';
import { fetchCatalogCounts } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const counts = await fetchCatalogCounts();
    return NextResponse.json({
      status: 'ok',
      service: 'twiggy-genie',
      database: 'connected',
      catalog: counts,
      llm: {
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
        groqConfigured: Boolean(process.env.GROQ_API_KEY),
        openRouterConfigured: Boolean(process.env.OPENROUTER_API_KEY),
        activeModel: process.env.GEMINI_API_KEY
          ? process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'
          : process.env.GROQ_API_KEY
            ? process.env.GROQ_MODEL || 'llama-3.3-70b-versatile'
            : process.env.OPENROUTER_API_KEY
              ? process.env.OPENROUTER_MODEL || 'google/gemini-helium'
              : 'unconfigured',
      },
      mcp: {
        endpoint: '/mcp',
        evalTokenEndpoint: '/api/eval/token',
        tools: [
          'search_restaurants',
          'get_menu',
          'add_to_cart',
          'view_cart',
          'preview_order',
          'place_order',
          'track_order',
          'cancel_order',
        ],
      },
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      { status: 'error', message: err instanceof Error ? err.message : 'Health check failed' },
      { status: 500 }
    );
  }
}
