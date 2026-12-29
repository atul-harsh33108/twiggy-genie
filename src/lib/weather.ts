import { getCityDefaults, getISTMealContext } from './geo';

export interface CityWeather {
  city: string;
  tempC: number;
  feelsLikeC: number;
  condition: string;
  isRainy: boolean;
  weatherCode: number;
  foodHint: string;
  mealContext: { hour: number; meal: string; hint: string };
  source: 'open-meteo' | 'fallback';
  fetchedAt: string;
}

const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes per city
const weatherCache = new Map<string, { expiresAt: number; data: CityWeather }>();

function mapWmoCode(code: number): { condition: string; isRainy: boolean } {
  if (code === 0) return { condition: 'Clear', isRainy: false };
  if (code === 1 || code === 2) return { condition: 'Partly Cloudy', isRainy: false };
  if (code === 3) return { condition: 'Overcast', isRainy: false };
  if (code === 45 || code === 48) return { condition: 'Foggy', isRainy: false };
  if (code >= 51 && code <= 57) return { condition: 'Drizzle', isRainy: true };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { condition: 'Rainy', isRainy: true };
  if (code >= 95) return { condition: 'Thunderstorm', isRainy: true };
  return { condition: 'Pleasant', isRainy: false };
}

function buildFoodHint(tempC: number, isRainy: boolean, meal: string): string {
  if (isRainy) {
    return `It's rainy right now — warm comfort food like crispy dosas, spicy street food, or steaming biryani hits the spot!`;
  }
  if (tempC >= 31) {
    return `Warm ${tempC}°C weather — lighter, refreshing options like salads, idli, upma, or cooling desserts work best.`;
  }
  if (tempC <= 20) {
    return `Cool ${tempC}°C weather — hearty, spicy curries, hot biryani, or fresh Chinese dishes are great for ${meal}.`;
  }
  return `Pleasant ${tempC}°C weather — balanced ${meal} picks like South Indian, North Indian, or healthy bowls are popular.`;
}

function fallbackWeather(city: string, lat: number): CityWeather {
  const mealContext = getISTMealContext();
  const baseTemp = lat > 25 ? 21 : lat < 14 ? 27 : 26;
  return {
    city,
    tempC: baseTemp,
    feelsLikeC: baseTemp,
    condition: 'Pleasant',
    isRainy: false,
    weatherCode: 1,
    foodHint: buildFoodHint(baseTemp, false, mealContext.meal),
    mealContext,
    source: 'fallback',
    fetchedAt: new Date().toISOString(),
  };
}

/**
 * Fetches live weather for one of Twiggy's 6 Indian cities via Open-Meteo (free, no API key).
 * Uses a 10-minute in-memory cache and strict 1.8s timeout with graceful fallback.
 */
export async function getCityWeather(cityInput?: string | null): Promise<CityWeather> {
  const { city, lat, lng } = getCityDefaults(cityInput ?? 'Bengaluru');
  const key = city.toLowerCase();
  const cached = weatherCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return { ...cached.data, mealContext: getISTMealContext() };
  }

  const mealContext = getISTMealContext();
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,apparent_temperature,weather_code`;
    const res = await fetch(url, { signal: AbortSignal.timeout(1800) });
    if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);

    const json = (await res.json()) as {
      current?: { temperature_2m?: number; apparent_temperature?: number; weather_code?: number };
    };
    const tempC = Math.round(json.current?.temperature_2m ?? 26);
    const feelsLikeC = Math.round(json.current?.apparent_temperature ?? tempC);
    const weatherCode = Number(json.current?.weather_code ?? 1);
    const { condition, isRainy } = mapWmoCode(weatherCode);

    const data: CityWeather = {
      city,
      tempC,
      feelsLikeC,
      condition,
      isRainy,
      weatherCode,
      foodHint: buildFoodHint(tempC, isRainy, mealContext.meal),
      mealContext,
      source: 'open-meteo',
      fetchedAt: new Date().toISOString(),
    };
    weatherCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, data });
    return data;
  } catch {
    return fallbackWeather(city, lat);
  }
}
