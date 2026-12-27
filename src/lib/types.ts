export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';
export type VegType = 'veg' | 'egg' | 'nonveg';
export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string[];
  budget: number;
  is_eval?: boolean;
  created_at?: string;
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface DishWithSafety extends Dish {
  safe_for_user: boolean;
  safety_reason?: string;
  delivery_eta_minutes: number;
}

export interface RestaurantSearchResult extends Restaurant {
  description_raw_had_injection: boolean;
  distance_km: number;
  travel_minutes: number;
  estimated_eta_minutes: number;
  min_dish_price: number | null;
  safe_dish_count: number;
  matching_dishes: DishWithSafety[];
}

export interface CartItem {
  dish_id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  unit_price: number;
  prep_minutes: number;
  rating: number;
  quantity: number;
  line_total: number;
}

export interface CartSummary {
  restaurant: (Omit<Restaurant, 'description'> & { description: string; injection_stripped?: boolean }) | null;
  items: CartItem[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  total_amount: number;
  estimated_eta_minutes: number | null;
  distance_km: number | null;
  budget_limit: number;
  budget_warning: string | null;
  exceeds_2000_threshold: boolean;
}

export interface OrderConfirmation {
  id: string;
  user_id: string;
  restaurant_id: string;
  cart_snapshot: CartItem[];
  subtotal: number;
  delivery_fee: number;
  total_amount: number;
  delivery_address: string;
  eta_minutes: number;
  requires_high_value_confirm: boolean;
  expires_at: string;
  used_at: string | null;
  created_at: string;
}

export interface OrderRecord {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  confirmation_id: string;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  total_amount: number;
  delivery_address: string;
  eta_minutes: number;
  status: OrderStatus;
  cancel_reason: string | null;
  placed_at: string;
  cancelled_at: string | null;
}

export interface OrderTrackingView extends OrderRecord {
  timeline: {
    status: Exclude<OrderStatus, 'CANCELLED'>;
    label: string;
    completed: boolean;
    current: boolean;
  }[];
  elapsed_seconds: number;
  cancellable: boolean;
  eta_remaining_minutes: number;
}

export interface ToolTraceEvent {
  id: string;
  name: string;
  args: Record<string, unknown>;
  result?: unknown;
  isError?: boolean;
  durationMs?: number;
}

export class CommerceError extends Error {
  code: string;
  status: number;
  details?: Record<string, unknown>;

  constructor(code: string, message: string, status = 400, details?: Record<string, unknown>) {
    super(message);
    this.name = 'CommerceError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}
