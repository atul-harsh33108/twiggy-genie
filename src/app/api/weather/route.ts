import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth';
import { getCityWeather } from '@/lib/weather';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const url = new URL(request.url);
  let city = url.searchParams.get('city');
  if (!city) {
    const auth = await authenticateRequest(request).catch(() => null);
    city = auth?.user.city ?? 'Bengaluru';
  }
  const weather = await getCityWeather(city);
  return NextResponse.json(weather);
}
