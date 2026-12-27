import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type { Dish, Restaurant } from './types';

let cachedClient: SupabaseClient | null = null;

function getSupabase(): SupabaseClient {
  if (cachedClient) return cachedClient;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY.');
  }
  cachedClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return cachedClient;
}

function getRpcSecret(): string {
  const secret = process.env.DB_RPC_SECRET;
  if (!secret) {
    throw new Error('Missing DB_RPC_SECRET environment variable.');
  }
  return secret;
}

export async function callRpc<T>(fnName: string, params: Record<string, unknown> = {}): Promise<T> {
  const supabase = getSupabase();
  const { data, error } = await supabase.rpc(fnName, {
    p_secret: getRpcSecret(),
    ...params,
  });
  if (error) {
    throw error;
  }
  return data as T;
}

export async function fetchRestaurants(filters?: { city?: string; cuisine?: string }): Promise<Restaurant[]> {
  const supabase = getSupabase();
  let query = supabase.from('restaurants').select('*').order('id');
  if (filters?.city) {
    query = query.ilike('city', filters.city);
  }
  if (filters?.cuisine) {
    query = query.ilike('cuisine', `%${filters.cuisine}%`);
  }
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as Restaurant[];
}

export async function fetchRestaurantById(restaurantId: string): Promise<Restaurant | null> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('restaurants')
    .select('*')
    .eq('id', restaurantId.toUpperCase())
    .maybeSingle();
  if (error) throw error;
  return (data as Restaurant) ?? null;
}

export async function fetchDishesByRestaurantIds(restaurantIds: string[]): Promise<Dish[]> {
  if (restaurantIds.length === 0) return [];
  const supabase = getSupabase();
  // Supabase REST caps rows per call at 1,000; paginate cleanly if needed.
  const all: Dish[] = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from('dishes')
      .select('*')
      .in('restaurant_id', restaurantIds)
      .order('id')
      .range(from, from + pageSize - 1);
    if (error) throw error;
    const rows = (data ?? []) as Dish[];
    all.push(...rows);
    if (rows.length < pageSize) break;
  }
  return all;
}

export async function fetchDishesForRestaurant(restaurantId: string): Promise<Dish[]> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('dishes')
    .select('*')
    .eq('restaurant_id', restaurantId.toUpperCase())
    .order('id');
  if (error) throw error;
  return (data ?? []) as Dish[];
}

export async function fetchDishWithRestaurant(dishId: string): Promise<{ dish: Dish; restaurant: Restaurant } | null> {
  const supabase = getSupabase();
  const { data: dish, error: dishErr } = await supabase
    .from('dishes')
    .select('*')
    .eq('id', dishId.toUpperCase())
    .maybeSingle();
  if (dishErr) throw dishErr;
  if (!dish) return null;

  const restaurant = await fetchRestaurantById((dish as Dish).restaurant_id);
  if (!restaurant) return null;
  return { dish: dish as Dish, restaurant };
}

export async function fetchCatalogCounts(): Promise<{ restaurants: number; dishes: number }> {
  const supabase = getSupabase();
  const [{ count: rCount }, { count: dCount }] = await Promise.all([
    supabase.from('restaurants').select('id', { count: 'exact', head: true }),
    supabase.from('dishes').select('id', { count: 'exact', head: true }),
  ]);
  return { restaurants: rCount ?? 0, dishes: dCount ?? 0 };
}
