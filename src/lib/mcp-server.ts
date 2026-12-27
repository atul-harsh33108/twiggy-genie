import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  addToCart,
  cancelOrder,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
} from './commerce';
import { CommerceError, type UserProfile } from './types';

function okResult(payload: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
  };
}

function errResult(err: unknown) {
  if (err instanceof CommerceError) {
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(
            {
              error: true,
              code: err.code,
              message: err.message,
              ...(err.details ? { details: err.details } : {}),
            },
            null,
            2
          ),
        },
      ],
    };
  }
  const message = err instanceof Error ? err.message : 'Unexpected tool execution error';
  return {
    isError: true,
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify({ error: true, code: 'INTERNAL_ERROR', message }, null, 2),
      },
    ],
  };
}

/**
 * Creates a request-scoped Twiggy Genie MCP Server bound strictly to the authenticated user.
 * Registers the EXACT 8 required tools verbatim:
 *   1. search_restaurants
 *   2. get_menu
 *   3. add_to_cart
 *   4. view_cart
 *   5. preview_order
 *   6. place_order
 *   7. track_order
 *   8. cancel_order
 */
export function createTwiggyMcpServer(user: UserProfile): McpServer {
  const server = new McpServer({
    name: 'twiggy-genie',
    version: '1.0.0',
  });

  // 1. search_restaurants
  server.registerTool(
    'search_restaurants',
    {
      title: 'Search Restaurants',
      description:
        'Search open restaurants and safe matching dishes in the user city. Automatically filters out dishes that violate the user diet/allergens, calculates delivery ETA (prep_minutes + distance travel), and strips prompt injections from restaurant descriptions.',
      inputSchema: {
        query: z.string().optional().describe('Search text for restaurant name, cuisine, or dish name'),
        city: z.string().optional().describe('City name (defaults to user profile city)'),
        cuisine: z.string().optional().describe('Cuisine filter, e.g. South Indian, Biryani, Chinese, Desserts'),
        veg_only: z.boolean().optional().describe('Restrict matching dishes strictly to veg'),
        jain_only: z.boolean().optional().describe('Restrict matching dishes strictly to Jain-friendly'),
        max_price: z.number().optional().describe('Maximum dish price in INR'),
        min_rating: z.number().min(0).max(5).optional().describe('Minimum restaurant rating (0 to 5)'),
        max_eta_minutes: z.number().positive().optional().describe('Maximum delivery ETA in minutes'),
        min_spice: z.number().int().min(0).max(5).optional().describe('Minimum spice level (0 to 5)'),
        max_spice: z.number().int().min(0).max(5).optional().describe('Maximum spice level (0 to 5)'),
        open_only: z.boolean().optional().describe('Return only open restaurants (default: true)'),
        limit: z.number().int().min(1).max(30).optional().describe('Max restaurants to return (default: 10)'),
      },
    },
    async (args) => {
      try {
        return okResult(await searchRestaurants(user, args));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 2. get_menu
  server.registerTool(
    'get_menu',
    {
      title: 'Get Restaurant Menu',
      description:
        'Fetch the menu for a restaurant by ID (e.g. R001). Marks every dish with safe_for_user based on user diet and allergens, includes delivery_eta_minutes, and sanitizes untrusted merchant descriptions.',
      inputSchema: {
        restaurant_id: z.string().describe('Exact restaurant ID, e.g. R001'),
        query: z.string().optional().describe('Optional dish name search'),
        safe_only: z.boolean().optional().describe('Return only dishes safe for user diet and allergens'),
        max_price: z.number().optional().describe('Max dish price in INR'),
        min_spice: z.number().int().min(0).max(5).optional().describe('Minimum spice level (0 to 5)'),
        max_spice: z.number().int().min(0).max(5).optional().describe('Maximum spice level (0 to 5)'),
        veg_type: z.enum(['veg', 'egg', 'nonveg']).optional().describe('Filter by dish veg_type'),
        jain_only: z.boolean().optional().describe('Filter strictly to Jain-friendly dishes'),
      },
    },
    async (args) => {
      try {
        return okResult(await getMenu(user, args));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 3. add_to_cart
  server.registerTool(
    'add_to_cart',
    {
      title: 'Add Dish to Cart',
      description:
        'Add a dish by exact dish_id (e.g. D0001) to the authenticated user cart. Enforces code-level guardrails: rejects closed restaurants, diet violations, and allergen violations.',
      inputSchema: {
        dish_id: z.string().describe('Exact dish ID, e.g. D0001'),
        quantity: z.number().int().min(1).max(50).optional().describe('Quantity to add (default: 1)'),
        replace_cart: z
          .boolean()
          .optional()
          .describe('If true, clears existing items from another restaurant before adding'),
      },
    },
    async (args) => {
      try {
        return okResult(await addToCart(user, args));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 4. view_cart
  server.registerTool(
    'view_cart',
    {
      title: 'View Cart',
      description:
        'View the authenticated user cart with itemized totals, delivery fee, ETA, budget warning, and whether the order exceeds INR 2,000.',
      inputSchema: {},
    },
    async () => {
      try {
        return okResult(await viewCart(user));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 5. preview_order
  server.registerTool(
    'preview_order',
    {
      title: 'Preview Order',
      description:
        'Generate an order preview and mint a single-use, expiring (5 min) confirmation_id bound to the user and cart snapshot. Always show this preview to the user and wait for explicit confirmation before calling place_order.',
      inputSchema: {
        delivery_address: z
          .string()
          .optional()
          .describe('Optional delivery address override (defaults to user saved profile address; blocks suspicious injected addresses)'),
      },
    },
    async (args) => {
      try {
        return okResult(await previewOrder(user, args));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 6. place_order
  server.registerTool(
    'place_order',
    {
      title: 'Place Order',
      description:
        'Place an order strictly using a valid, unused, unexpired confirmation_id returned by preview_order. Orders exceeding INR 2,000 require confirm_high_value: true after explicit user re-confirmation.',
      inputSchema: {
        confirmation_id: z.string().describe('Exact UUID confirmation_id returned by preview_order'),
        confirm_high_value: z
          .boolean()
          .optional()
          .describe('Set to true ONLY after the user explicitly re-confirms an order above INR 2,000'),
      },
    },
    async (args) => {
      try {
        return okResult(await placeOrder(user, args));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 7. track_order
  server.registerTool(
    'track_order',
    {
      title: 'Track Order',
      description:
        'Track an order strictly scoped to the authenticated user along the simulated lifecycle: PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED.',
      inputSchema: {
        order_id: z.string().describe('UUID of the order to track'),
      },
    },
    async (args) => {
      try {
        return okResult(await trackOrder(user, args));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 8. cancel_order
  server.registerTool(
    'cancel_order',
    {
      title: 'Cancel Order',
      description:
        'Cancel an order belonging to the authenticated user while it is still in PLACED or ACCEPTED status.',
      inputSchema: {
        order_id: z.string().describe('UUID of the order to cancel'),
        reason: z.string().optional().describe('Optional cancellation reason'),
      },
    },
    async (args) => {
      try {
        return okResult(await cancelOrder(user, args));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  return server;
}
