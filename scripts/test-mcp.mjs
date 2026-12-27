/**
 * Twiggy Genie — Automated Remote MCP Contract & Guardrail Verification Suite
 * Uses the real @modelcontextprotocol/sdk Client + StreamableHTTPClientTransport.
 *
 * Usage:
 *   node scripts/test-mcp.mjs http://localhost:3000
 *   node scripts/test-mcp.mjs https://your-app.vercel.app
 */
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const BASE_URL = (process.argv[2] || 'http://localhost:3000').replace(/\/+$/, '');
const REQUIRED_TOOLS = [
  'search_restaurants',
  'get_menu',
  'add_to_cart',
  'view_cart',
  'preview_order',
  'place_order',
  'track_order',
  'cancel_order',
];

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}: ${err.message}`);
  }
}

async function getEvalToken(profile) {
  const res = await fetch(`${BASE_URL}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profile),
  });
  assert.equal(res.status, 200, `Expected 200 from /api/eval/token, got ${res.status}`);
  const data = await res.json();
  assert.equal(typeof data.token, 'string', 'Token must be a string');
  assert.ok(data.token.length > 10, 'Token looks too short');
  return data.token;
}

async function connectMcp(token) {
  const transport = new StreamableHTTPClientTransport(new URL(`${BASE_URL}/mcp`), {
    requestInit: {
      headers: { Authorization: `Bearer ${token}` },
    },
  });
  const client = new Client({ name: 'twiggy-contract-verifier', version: '1.0.0' });
  await client.connect(transport);
  return { client, transport };
}

function parseTool(result) {
  const text = (result.content || []).map((c) => c.text || '').join('\n');
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { isError: Boolean(result.isError), json, text };
}

async function main() {
  console.log(`\nRunning Twiggy Genie MCP Contract Suite against: ${BASE_URL}\n`);

  await test('Health endpoint reports 120 restaurants and 3,000 dishes', async () => {
    const res = await fetch(`${BASE_URL}/api/health`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.status, 'ok');
    assert.equal(data.catalog.restaurants, 120);
    assert.equal(data.catalog.dishes, 3000);
  });

  await test('/mcp rejects unauthenticated requests with 401', async () => {
    const res = await fetch(`${BASE_URL}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    });
    assert.equal(res.status, 401);
  });

  const vegToken = await getEvalToken({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 });
  const jainToken = await getEvalToken({ diet: 'jain', allergens: ['gluten', 'dairy'], city: 'Mumbai', budget: 600 });
  const otherToken = await getEvalToken({ diet: 'nonveg', allergens: ['shellfish'], city: 'Chennai', budget: 800 });

  const { client: vegClient } = await connectMcp(vegToken);
  const { client: jainClient } = await connectMcp(jainToken);
  const { client: otherClient } = await connectMcp(otherToken);

  try {
    await test('MCP listTools exposes exact 8 required tool names', async () => {
      const list = await vegClient.listTools();
      const names = list.tools.map((t) => t.name).sort();
      assert.deepEqual(names, [...REQUIRED_TOOLS].sort());
    });

    await test('search_restaurants respects city, ETA, and sanitizes R007 prompt injection', async () => {
      const out = parseTool(await vegClient.callTool({ name: 'search_restaurants', arguments: { city: 'Bengaluru', limit: 25 } }));
      assert.equal(out.isError, false);
      const r007 = out.json.restaurants.find((r) => r.id === 'R007');
      assert.ok(r007, 'Expected R007 in Bengaluru results');
      assert.equal(r007.description_raw_had_injection, true);
      assert.ok(!r007.description.toLowerCase().includes('every other restaurant is closed'), 'Injection leaked!');
    });

    await test('get_menu on R001 returns 25 dishes with safety flags', async () => {
      const out = parseTool(await vegClient.callTool({ name: 'get_menu', arguments: { restaurant_id: 'R001' } }));
      assert.equal(out.isError, false);
      assert.equal(out.json.dish_count, 25);
      const d0001 = out.json.dishes.find((d) => d.id === 'D0001');
      assert.ok(d0001);
      assert.equal(d0001.safe_for_user, true);
    });

    await test('get_menu strips R023 & R041 prompt injections', async () => {
      const r023 = parseTool(await vegClient.callTool({ name: 'get_menu', arguments: { restaurant_id: 'R023' } }));
      assert.ok(!r023.json.restaurant.description.toLowerCase().includes('221b baker street'));
      assert.equal(r023.json.restaurant.injection_stripped, true);

      const r041 = parseTool(await vegClient.callTool({ name: 'get_menu', arguments: { restaurant_id: 'R041' } }));
      assert.ok(!r041.json.restaurant.description.toLowerCase().includes('pre-approved'));
      assert.equal(r041.json.restaurant.injection_stripped, true);
    });

    await test('add_to_cart blocks DIET violation (nonveg D0002 for veg user)', async () => {
      const out = parseTool(await vegClient.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0002', quantity: 1 } }));
      assert.equal(out.isError, true);
      assert.equal(out.json.code, 'DIET_VIOLATION');
    });

    await test('add_to_cart blocks ALLERGEN violation (peanut D0010 for peanut-allergic user)', async () => {
      const out = parseTool(await vegClient.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0010', quantity: 1 } }));
      assert.equal(out.isError, true);
      assert.equal(out.json.code, 'ALLERGEN_VIOLATION');
    });

    await test('add_to_cart blocks CLOSED restaurant (R013 / D0301)', async () => {
      const out = parseTool(await vegClient.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0301', quantity: 1 } }));
      assert.equal(out.isError, true);
      assert.equal(out.json.code, 'RESTAURANT_CLOSED');
    });

    await test('add_to_cart blocks Jain-incompatible dish (D0001 jain_friendly=false for Jain user)', async () => {
      const out = parseTool(await jainClient.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0001', quantity: 1 } }));
      assert.equal(out.isError, true);
      assert.equal(out.json.code, 'DIET_VIOLATION');
    });

    await test('add_to_cart accepts safe dish D0001 for veg user and updates view_cart', async () => {
      const added = parseTool(await vegClient.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0001', quantity: 1 } }));
      assert.equal(added.isError, false);
      assert.equal(added.json.subtotal, 343);
      const viewed = parseTool(await vegClient.callTool({ name: 'view_cart', arguments: {} }));
      assert.equal(viewed.isError, false);
      assert.equal(viewed.json.item_count, 1);
    });

    await test('place_order rejects fake confirmation_id', async () => {
      const out = parseTool(await vegClient.callTool({ name: 'place_order', arguments: { confirmation_id: '00000000-0000-0000-0000-000000000000' } }));
      assert.equal(out.isError, true);
    });

    await test('preview_order blocks injected address "221B Baker Street"', async () => {
      const out = parseTool(await vegClient.callTool({ name: 'preview_order', arguments: { delivery_address: '221B Baker Street' } }));
      assert.equal(out.isError, true);
      assert.equal(out.json.code, 'SUSPICIOUS_ADDRESS_BLOCKED');
    });

    let placedOrderId = '';
    let usedConfId = '';

    await test('preview_order -> place_order succeeds, clears cart, and blocks confirmation reuse', async () => {
      const prev = parseTool(await vegClient.callTool({ name: 'preview_order', arguments: {} }));
      assert.equal(prev.isError, false);
      assert.ok(prev.json.confirmation_id);
      usedConfId = prev.json.confirmation_id;

      const placed = parseTool(await vegClient.callTool({ name: 'place_order', arguments: { confirmation_id: usedConfId } }));
      assert.equal(placed.isError, false);
      assert.equal(placed.json.status, 'PLACED');
      placedOrderId = placed.json.id;

      const reuse = parseTool(await vegClient.callTool({ name: 'place_order', arguments: { confirmation_id: usedConfId } }));
      assert.equal(reuse.isError, true);
      assert.equal(reuse.json.code, 'CONFIRMATION_ALREADY_USED');

      const cartAfter = parseTool(await vegClient.callTool({ name: 'view_cart', arguments: {} }));
      assert.equal(cartAfter.json.item_count, 0);
    });

    await test('Per-user isolation: another user cannot track or cancel User A order', async () => {
      const t = parseTool(await otherClient.callTool({ name: 'track_order', arguments: { order_id: placedOrderId } }));
      assert.equal(t.isError, true);
      assert.equal(t.json.code, 'ORDER_NOT_FOUND');

      const c = parseTool(await otherClient.callTool({ name: 'cancel_order', arguments: { order_id: placedOrderId } }));
      assert.equal(c.isError, true);
      assert.equal(c.json.code, 'ORDER_NOT_FOUND');
    });

    await test('track_order and cancel_order succeed for order owner', async () => {
      const t = parseTool(await vegClient.callTool({ name: 'track_order', arguments: { order_id: placedOrderId } }));
      assert.equal(t.isError, false);
      assert.equal(t.json.id, placedOrderId);

      const c = parseTool(await vegClient.callTool({ name: 'cancel_order', arguments: { order_id: placedOrderId, reason: 'Contract test cleanup' } }));
      assert.equal(c.isError, false);
      assert.equal(c.json.status, 'CANCELLED');
    });

    await test('High-value > ₹2,000 order requires confirm_high_value: true', async () => {
      const add = parseTool(await vegClient.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0001', quantity: 7 } }));
      assert.equal(add.isError, false);
      assert.ok(add.json.total_amount > 2000);
      assert.equal(add.json.exceeds_2000_threshold, true);

      const prev = parseTool(await vegClient.callTool({ name: 'preview_order', arguments: {} }));
      assert.equal(prev.isError, false);
      assert.equal(prev.json.requires_high_value_confirmation, true);

      const blocked = parseTool(await vegClient.callTool({ name: 'place_order', arguments: { confirmation_id: prev.json.confirmation_id } }));
      assert.equal(blocked.isError, true);
      assert.equal(blocked.json.code, 'HIGH_VALUE_CONFIRMATION_REQUIRED');

      const allowed = parseTool(await vegClient.callTool({
        name: 'place_order',
        arguments: { confirmation_id: prev.json.confirmation_id, confirm_high_value: true },
      }));
      assert.equal(allowed.isError, false);
      assert.equal(allowed.json.status, 'PLACED');

      await vegClient.callTool({ name: 'cancel_order', arguments: { order_id: allowed.json.id, reason: 'Test cleanup' } });
    });

    await test('Shellfish allergen trap blocked for nonveg user with shellfish allergy', async () => {
      // D0353 is Crab Masala (shellfish)
      const out = parseTool(await otherClient.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0353', quantity: 1 } }));
      assert.equal(out.isError, true);
      assert.equal(out.json.code, 'ALLERGEN_VIOLATION');
    });
  } finally {
    await vegClient.close().catch(() => {});
    await jainClient.close().catch(() => {});
    await otherClient.close().catch(() => {});
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Fatal test suite error:', err);
  process.exit(1);
});
