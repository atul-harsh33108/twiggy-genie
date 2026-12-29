'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Send,
  Mic,
  MicOff,
  ShoppingBag,
  Clock,
  ShieldCheck,
  Sparkles,
  LogOut,
  Terminal,
  Trash2,
  Plus,
  Minus,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Volume2,
  VolumeX,
  Users,
  CloudSun,
  CloudRain,
  Square,
} from 'lucide-react';
import type { CartSummary, OrderTrackingView, ToolTraceEvent, UserProfile } from '@/lib/types';
import type { CityWeather } from '@/lib/weather';
import LiveOrderCard from './LiveOrderCard';
import McpConnectDialog from './McpConnectDialog';
import ProfileDialog from './ProfileDialog';
import GroupOrderDialog from './GroupOrderDialog';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  tools?: ToolTraceEvent[];
  order?: OrderTrackingView;
  providerMeta?: string;
}

const STARTER_PROMPTS = [
  'Order something spicy under ₹300 that arrives in 30 min',
  'Kuch chatpata veg khana order karo (Hinglish)',
  'Get me a light Jain lunch',
  'Order 10 paneer biryanis for the office',
  'Suggest something nice for right now',
];

export default function GenieApp() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState('');
  const [booting, setBooting] = useState(true);

  // Auth form state
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [diet, setDiet] = useState('veg');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  // Workspace state
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [orders, setOrders] = useState<OrderTrackingView[]>([]);
  const [sideTab, setSideTab] = useState<'cart' | 'orders'>('cart');
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({});
  const [showMcp, setShowMcp] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [showGroup, setShowGroup] = useState(false);
  const [listening, setListening] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [weather, setWeather] = useState<CityWeather | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingId(null);
  }, []);

  const speakText = useCallback((rawText: string, messageId: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speakingId === messageId) {
      stopSpeaking();
      return;
    }
    window.speechSynthesis.cancel();
    const cleaned = rawText
      .replace(/```[\s\S]*?```/g, '')
      .replace(/[*_#`~>]/g, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/₹/g, 'rupees ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) return;
    const utter = new SpeechSynthesisUtterance(cleaned);
    utter.lang = 'en-IN';
    utter.rate = 1.02;
    const voices = window.speechSynthesis.getVoices();
    const preferred =
      voices.find((v) => v.lang.toLowerCase() === 'en-in') ||
      voices.find((v) => v.lang.toLowerCase().startsWith('en'));
    if (preferred) utter.voice = preferred;
    utter.onend = () => setSpeakingId((cur) => (cur === messageId ? null : cur));
    utter.onerror = () => setSpeakingId((cur) => (cur === messageId ? null : cur));
    setSpeakingId(messageId);
    window.speechSynthesis.speak(utter);
  }, [speakingId, stopSpeaking]);

  const loadWeather = useCallback(async (targetCity: string) => {
    try {
      const res = await fetch(`/api/weather?city=${encodeURIComponent(targetCity)}`);
      if (res.ok) setWeather(await res.json());
    } catch {
      // graceful silent fallback
    }
  }, []);

  useEffect(() => {
    if (user?.city) loadWeather(user.city);
  }, [user?.city, loadWeather]);

  const loadWorkspace = useCallback(async () => {
    const [cartRes, ordersRes] = await Promise.all([fetch('/api/cart'), fetch('/api/orders')]);
    if (cartRes.ok) setCart(await cartRes.json());
    if (ordersRes.ok) {
      const data = await ordersRes.json();
      setOrders(data.orders ?? []);
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/profile');
        if (res.ok) {
          const data = await res.json();
          setUser(data.user);
          setToken(data.token ?? '');
          await loadWorkspace();
        }
      } finally {
        setBooting(false);
      }
    })();
  }, [loadWorkspace]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const seedWelcome = (u: UserProfile) => {
    setMessages([
      {
        id: 'welcome',
        role: 'assistant',
        content: `Namaste ${u.name}! I'm **Genie**, connected to Twiggy's live MCP server with your **${u.diet}** diet${
          u.allergens.length > 0 ? ` and **${u.allergens.join(', ')}** allergen blocks` : ''
        } enforced in backend code.\n\nTry asking in English or Hinglish — I'll always preview your cart and wait for your "yes" before placing an order.`,
      },
    ]);
  };

  const handleDemoLogin = async (variant: 'veg' | 'jain') => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await fetch('/api/auth/demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ variant }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Demo login failed');
      setUser(data.user);
      setToken(data.token ?? '');
      seedWelcome(data.user);
      await loadWorkspace();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Demo login failed');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    try {
      const endpoint = authMode === 'login' ? '/api/auth/login' : '/api/auth/signup';
      const payload =
        authMode === 'login'
          ? { email, password }
          : { email, password, name, city, diet, allergens: [], budget: 500 };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Authentication failed');
      setUser(data.user);
      setToken(data.token ?? '');
      seedWelcome(data.user);
      await loadWorkspace();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    stopSpeaking();
    await fetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
    setToken('');
    setCart(null);
    setOrders([]);
    setMessages([]);
    setWeather(null);
  };

  const sendMessage = async (textOverride?: string) => {
    const content = (textOverride ?? input).trim();
    if (!content || sending) return;
    setInput('');
    setSending(true);

    const userMsg: ChatMessage = { id: `u_${Date.now()}`, role: 'user', content };
    const assistantId = `a_${Date.now()}`;
    const assistantMsg: ChatMessage = { id: assistantId, role: 'assistant', content: '', tools: [] };
    let accumulatedReply = '';

    const historyForApi = [...messages, userMsg]
      .filter((m) => m.id !== 'welcome')
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, userMsg, assistantMsg]);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: historyForApi }),
      });

      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Request failed (${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const chunks = buffer.split('\n\n');
        buffer = chunks.pop() ?? '';

        for (const chunk of chunks) {
          const eventLine = chunk.split('\n').find((l) => l.startsWith('event:'));
          const dataLine = chunk.split('\n').find((l) => l.startsWith('data:'));
          if (!eventLine || !dataLine) continue;
          const eventName = eventLine.replace('event:', '').trim();
          const payload = JSON.parse(dataLine.replace('data:', '').trim());

          if (eventName === 'tool_call') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, tools: [...(m.tools ?? []), { id: payload.id, name: payload.name, args: payload.args }] }
                  : m
              )
            );
          } else if (eventName === 'tool_result') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      tools: (m.tools ?? []).map((t) => (t.id === payload.id ? payload : t)),
                    }
                  : m
              )
            );
          } else if (eventName === 'text_delta') {
            accumulatedReply += String(payload);
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + String(payload) } : m))
            );
          } else if (eventName === 'cart_update') {
            setCart(payload as CartSummary);
          } else if (eventName === 'order_update') {
            const ord = payload as OrderTrackingView;
            if (ord?.id) {
              setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, order: ord } : m)));
              setOrders((prev) => [ord, ...prev.filter((o) => o.id !== ord.id)]);
              setSideTab('orders');
            }
          } else if (eventName === 'done') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId && payload?.model
                  ? { ...m, providerMeta: `${payload.provider} · ${payload.model}` }
                  : m
              )
            );
          } else if (eventName === 'error') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, content: m.content || `⚠️ ${payload?.message || 'Error running Genie agent.'}` }
                  : m
              )
            );
          }
        }
      }
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? { ...m, content: `⚠️ ${err instanceof Error ? err.message : 'Network error'}` }
            : m
        )
      );
    } finally {
      setSending(false);
      if (autoSpeak && accumulatedReply.trim()) {
        speakText(accumulatedReply, assistantId);
      }
    }
  };

  const toggleVoice = () => {
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        onerror: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        onerror: () => void;
        start: () => void;
      };
    };
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR) {
      alert('Voice input requires Chrome or Edge Web Speech API support.');
      return;
    }
    const rec = new SR();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    setListening(true);
    rec.onresult = (e) => {
      const transcript = e.results?.[0]?.[0]?.transcript;
      if (transcript) setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    rec.start();
  };

  const adjustQty = async (dishId: string, nextQty: number) => {
    const res = await fetch('/api/cart', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dish_id: dishId, quantity: nextQty }),
    });
    if (res.ok) setCart(await res.json());
  };

  const clearEntireCart = async () => {
    const res = await fetch('/api/cart', { method: 'DELETE' });
    if (res.ok) setCart(await res.json());
  };

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-orange-600" />
      </div>
    );
  }

  // ============================================================================
  // Auth Landing Screen (with 1-click Demo buttons for evaluators in incognito)
  // ============================================================================
  if (!user) {
    return (
      <main className="mx-auto flex min-h-screen max-w-5xl flex-col justify-center px-4 py-12">
        <div className="grid gap-10 md:grid-cols-2 md:items-center">
          <div className="space-y-5">
            <div className="inline-flex items-center gap-2 rounded-full border border-orange-200 bg-orange-50 px-3 py-1 text-xs font-semibold text-orange-700">
              <Sparkles className="h-3.5 w-3.5" />
              Twiggy Genie · Remote MCP + AI Agent
            </div>
            <h1 className="text-4xl font-extrabold tracking-tight text-stone-900">
              Order food from any AI assistant, <span className="text-orange-600">safely, every time.</span>
            </h1>
            <p className="text-base text-stone-600">
              120 restaurants, 3,000 dishes across 6 Indian cities, a stateless Streamable HTTP MCP server at{' '}
              <code className="rounded bg-stone-200 px-1.5 py-0.5 text-xs font-semibold">/mcp</code>, and Genie — backed by code-level diet, allergen, closed-restaurant, ₹2,000 re-confirmation, and prompt-injection guardrails.
            </p>
            <div className="grid grid-cols-2 gap-3 text-xs text-stone-600">
              <div className="rounded-xl border border-stone-200 bg-white p-3">
                <p className="font-bold text-stone-900">8 Exact MCP Tools</p>
                <p className="mt-0.5">Works in Claude Desktop, Cursor & MCP Inspector</p>
              </div>
              <div className="rounded-xl border border-stone-200 bg-white p-3">
                <p className="font-bold text-stone-900">Code-Level Guardrails</p>
                <p className="mt-0.5">Allergens, diet, confirmation lock & anti-injection</p>
              </div>
            </div>
            <div className="space-y-2 pt-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Quick Incognito Demo Login</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => handleDemoLogin('veg')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-orange-700 disabled:opacity-60"
                >
                  Demo: Veg (Bengaluru, no peanut)
                </button>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => handleDemoLogin('jain')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-xs font-semibold text-stone-800 hover:bg-stone-50 disabled:opacity-60"
                >
                  Demo: Jain (Mumbai, no gluten)
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-xl shadow-stone-200/50">
            <div className="mb-4 flex rounded-xl bg-stone-100 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setAuthMode('login')}
                className={`flex-1 rounded-lg py-2 transition ${
                  authMode === 'login' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500'
                }`}
              >
                Log In
              </button>
              <button
                type="button"
                onClick={() => setAuthMode('signup')}
                className={`flex-1 rounded-lg py-2 transition ${
                  authMode === 'signup' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500'
                }`}
              >
                Sign Up
              </button>
            </div>

            <form onSubmit={handleAuthSubmit} className="space-y-3 text-sm">
              {authMode === 'signup' && (
                <>
                  <input
                    type="text"
                    placeholder="Full name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 focus:border-orange-500 focus:outline-none"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="rounded-xl border border-stone-300 bg-white px-3 py-2.5 focus:border-orange-500 focus:outline-none"
                    >
                      {['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'].map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                    <select
                      value={diet}
                      onChange={(e) => setDiet(e.target.value)}
                      className="rounded-xl border border-stone-300 bg-white px-3 py-2.5 focus:border-orange-500 focus:outline-none"
                    >
                      <option value="veg">Veg</option>
                      <option value="jain">Jain</option>
                      <option value="eggetarian">Eggetarian</option>
                      <option value="nonveg">Non-Veg</option>
                    </select>
                  </div>
                </>
              )}
              <input
                type="email"
                placeholder="Email address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 focus:border-orange-500 focus:outline-none"
              />
              <input
                type="password"
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 focus:border-orange-500 focus:outline-none"
              />
              {authError && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{authError}</p>}
              <button
                type="submit"
                disabled={authBusy}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-stone-900 py-2.5 text-sm font-semibold text-white hover:bg-stone-800 disabled:opacity-60"
              >
                {authBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                {authMode === 'login' ? 'Log In to Twiggy Genie' : 'Create Account'}
              </button>
              <p className="pt-1 text-center text-[11px] text-stone-400">
                Demo credentials: <code>demo.veg@twiggy.app</code> / <code>TwiggyDemo123!</code>
              </p>
            </form>
          </div>
        </div>
      </main>
    );
  }

  // ============================================================================
  // Main Authenticated Genie Workspace
  // ============================================================================
  return (
    <div className="flex h-screen flex-col overflow-hidden bg-stone-50">
      {/* Top Bar */}
      <header className="flex items-center justify-between border-b border-stone-200 bg-white px-4 py-3 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-600 text-white shadow-sm">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-extrabold leading-tight text-stone-900">Twiggy Genie</p>
            <p className="text-[11px] text-stone-500">
              {user.city} · <span className="font-semibold uppercase text-emerald-700">{user.diet}</span>
              {user.allergens.length > 0 && (
                <> · <span className="font-semibold text-rose-600">No {user.allergens.join(', ')}</span></>
              )}
              {' '}· Budget ₹{user.budget}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {weather && (
            <button
              type="button"
              onClick={() =>
                sendMessage(
                  `Suggest something great to eat for ${weather.tempC}°C ${weather.condition.toLowerCase()} weather during ${weather.mealContext.meal} right now.`
                )
              }
              title={weather.foodHint}
              className="hidden items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-100 md:inline-flex"
            >
              {weather.isRainy ? (
                <CloudRain className="h-3.5 w-3.5 text-sky-600" />
              ) : (
                <CloudSun className="h-3.5 w-3.5 text-amber-500" />
              )}
              <span>
                {weather.tempC}°C · {weather.condition}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowGroup(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
          >
            <Users className="h-3.5 w-3.5 text-orange-600" />
            <span className="hidden sm:inline">Group Order</span>
          </button>
          <button
            type="button"
            onClick={() => setShowProfile(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
            <span className="hidden sm:inline">Guardrails</span>
          </button>
          <button
            type="button"
            onClick={() => setShowMcp(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs font-semibold text-orange-700 hover:bg-orange-100"
          >
            <Terminal className="h-3.5 w-3.5" />
            <span>MCP</span>
          </button>
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Log out"
            className="rounded-xl border border-stone-200 p-1.5 text-stone-500 hover:bg-stone-100"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="grid flex-1 overflow-hidden lg:grid-cols-[1fr_370px]">
        {/* Left: Chat Stream */}
        <section className="flex flex-col overflow-hidden">
          <div className="thin-scroll flex-1 space-y-4 overflow-y-auto px-4 py-5 sm:px-6">
            {messages.length <= 1 && (
              <div className="mx-auto max-w-2xl pb-2">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-stone-400">
                  Quick Prompts
                </p>
                <div className="flex flex-wrap gap-2">
                  {weather && (
                    <button
                      type="button"
                      onClick={() =>
                        sendMessage(
                          `It is ${weather.tempC}°C and ${weather.condition.toLowerCase()} in ${weather.city} right now. Suggest something ideal for ${weather.mealContext.meal}!`
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-medium text-sky-800 transition hover:bg-sky-100"
                    >
                      {weather.isRainy ? <CloudRain className="h-3.5 w-3.5" /> : <CloudSun className="h-3.5 w-3.5 text-amber-500" />}
                      {weather.tempC}°C {weather.condition}: Suggest for now
                    </button>
                  )}
                  {STARTER_PROMPTS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => sendMessage(p)}
                      className="rounded-full border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 transition hover:border-orange-300 hover:bg-orange-50 hover:text-orange-800"
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="mx-auto max-w-2xl space-y-4">
              {messages.map((m) => (
                <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[88%] ${m.role === 'user' ? 'items-end' : 'items-start'} flex flex-col gap-1.5`}>
                    {/* Tool Trace Pills (G1) */}
                    {m.tools && m.tools.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {m.tools.map((t) => {
                          const isExp = Boolean(expandedTools[t.id]);
                          return (
                            <div key={t.id} className="w-full max-w-lg">
                              <button
                                type="button"
                                onClick={() => setExpandedTools((prev) => ({ ...prev, [t.id]: !prev[t.id] }))}
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11px] font-medium transition ${
                                  t.isError
                                    ? 'border-rose-200 bg-rose-50 text-rose-700'
                                    : t.durationMs !== undefined
                                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                      : 'border-amber-200 bg-amber-50 text-amber-800'
                                }`}
                              >
                                {t.isError ? (
                                  <AlertTriangle className="h-3 w-3" />
                                ) : t.durationMs !== undefined ? (
                                  <CheckCircle2 className="h-3 w-3" />
                                ) : (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                )}
                                <span>{t.name}</span>
                                {t.durationMs !== undefined && <span className="opacity-60">{t.durationMs}ms</span>}
                                {isExp ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                              </button>
                              {isExp && (
                                <pre className="mt-1 max-h-48 overflow-auto rounded-xl border border-stone-200 bg-stone-950 p-2.5 text-[10px] text-stone-200">
                                  {JSON.stringify({ args: t.args, result: t.result }, null, 2)}
                                </pre>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Message Bubble */}
                    <div
                      className={`rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap shadow-xs ${
                        m.role === 'user'
                          ? 'bg-orange-600 text-white'
                          : 'border border-stone-200 bg-white text-stone-800'
                      }`}
                    >
                      {m.content || (sending ? 'Thinking…' : '')}
                    </div>

                    {/* Live Order Card (G3) */}
                    {m.order && (
                      <div className="w-full max-w-md">
                        <LiveOrderCard
                          initialOrder={m.order}
                          onOrderUpdated={(updated) =>
                            setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)))
                          }
                        />
                      </div>
                    )}

                    {(m.providerMeta || (m.role === 'assistant' && m.content)) && (
                      <div className="flex items-center gap-2 px-1">
                        {m.role === 'assistant' && m.content && (
                          <button
                            type="button"
                            onClick={() => speakText(m.content, m.id)}
                            title={speakingId === m.id ? 'Stop reading' : 'Read aloud (TTS)'}
                            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium text-stone-500 hover:bg-stone-200/70 hover:text-stone-800"
                          >
                            {speakingId === m.id ? (
                              <>
                                <Square className="h-2.5 w-2.5 fill-current text-orange-600" />
                                Stop
                              </>
                            ) : (
                              <>
                                <Volume2 className="h-3 w-3" />
                                Listen
                              </>
                            )}
                          </button>
                        )}
                        {m.providerMeta && (
                          <span className="text-[10px] text-stone-400">{m.providerMeta}</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>
          </div>

          {/* Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="border-t border-stone-200 bg-white px-4 py-3"
          >
            <div className="mx-auto flex max-w-2xl items-center gap-2">
              <button
                type="button"
                onClick={toggleVoice}
                aria-label="Voice input"
                title="Voice input (Speech-to-Text)"
                className={`rounded-xl border p-2.5 transition ${
                  listening
                    ? 'border-rose-300 bg-rose-50 text-rose-600 animate-pulse'
                    : 'border-stone-200 bg-stone-50 text-stone-600 hover:bg-stone-100'
                }`}
              >
                {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (autoSpeak) stopSpeaking();
                  setAutoSpeak((v) => !v);
                }}
                aria-label={autoSpeak ? 'Disable auto voice replies' : 'Enable auto voice replies'}
                title={autoSpeak ? 'Auto-speak ON (click to mute)' : 'Auto-speak OFF (read replies aloud)'}
                className={`rounded-xl border p-2.5 transition ${
                  autoSpeak
                    ? 'border-orange-300 bg-orange-50 text-orange-700'
                    : 'border-stone-200 bg-stone-50 text-stone-500 hover:bg-stone-100'
                }`}
              >
                {autoSpeak ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder='Try: "spicy veg under ₹300, no peanuts" or "yes confirm order"...'
                disabled={sending}
                className="flex-1 rounded-xl border border-stone-300 bg-stone-50 px-4 py-2.5 text-sm focus:border-orange-500 focus:bg-white focus:outline-none disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
              >
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                <span className="hidden sm:inline">Send</span>
              </button>
            </div>
          </form>
        </section>

        {/* Right: Live Cart & Orders Panel */}
        <aside className="hidden flex-col border-l border-stone-200 bg-white lg:flex">
          <div className="flex border-b border-stone-200 p-2">
            <button
              type="button"
              onClick={() => setSideTab('cart')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
                sideTab === 'cart' ? 'bg-orange-50 text-orange-700' : 'text-stone-500 hover:bg-stone-50'
              }`}
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              Cart ({cart?.item_count ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setSideTab('orders')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
                sideTab === 'orders' ? 'bg-orange-50 text-orange-700' : 'text-stone-500 hover:bg-stone-50'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              Orders ({orders.length})
            </button>
          </div>

          <div className="thin-scroll flex-1 overflow-y-auto p-4">
            {sideTab === 'cart' ? (
              !cart || cart.items.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center text-center text-stone-400">
                  <ShoppingBag className="mb-2 h-10 w-10 opacity-30" />
                  <p className="text-sm font-medium text-stone-500">Your cart is empty</p>
                  <p className="mt-1 text-xs">Ask Genie to search restaurants and add safe dishes.</p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-start justify-between rounded-xl bg-stone-50 p-3">
                    <div>
                      <p className="text-xs font-bold text-stone-900">{cart.restaurant?.name}</p>
                      <p className="text-[11px] text-stone-500">
                        {cart.restaurant?.cuisine} · ETA ~{cart.estimated_eta_minutes} min ({cart.distance_km} km)
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={clearEntireCart}
                      title="Clear cart"
                      className="rounded-lg p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    {cart.items.map((item) => (
                      <div key={item.dish_id} className="rounded-xl border border-stone-200 p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-semibold text-stone-900">{item.name}</p>
                            <p className="font-mono text-[10px] text-stone-400">
                              {item.dish_id} · ₹{item.unit_price} · spice {item.spice_level}/5
                            </p>
                          </div>
                          <span className="text-xs font-bold text-stone-900">₹{item.line_total}</span>
                        </div>
                        <div className="mt-2 flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => adjustQty(item.dish_id, item.quantity - 1)}
                            className="rounded-lg border border-stone-200 p-1 hover:bg-stone-100"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="min-w-[18px] text-center text-xs font-bold">{item.quantity}</span>
                          <button
                            type="button"
                            onClick={() => adjustQty(item.dish_id, item.quantity + 1)}
                            className="rounded-lg border border-stone-200 p-1 hover:bg-stone-100"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {cart.exceeds_2000_threshold && (
                    <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      <span>Order exceeds ₹2,000 — backend requires explicit double confirmation before placing.</span>
                    </div>
                  )}

                  {cart.budget_warning && !cart.exceeds_2000_threshold && (
                    <p className="rounded-xl bg-orange-50 px-3 py-2 text-xs text-orange-800">{cart.budget_warning}</p>
                  )}

                  <div className="space-y-1.5 border-t border-stone-200 pt-3 text-xs">
                    <div className="flex justify-between text-stone-600">
                      <span>Subtotal</span>
                      <span>₹{cart.subtotal}</span>
                    </div>
                    <div className="flex justify-between text-stone-600">
                      <span>Delivery Fee {cart.delivery_fee === 0 && '(Free > ₹300)'}</span>
                      <span>₹{cart.delivery_fee}</span>
                    </div>
                    <div className="flex justify-between pt-1 text-sm font-bold text-stone-900">
                      <span>Total</span>
                      <span>₹{cart.total_amount}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => sendMessage('Please preview my order so I can confirm it.')}
                    disabled={sending}
                    className="w-full rounded-xl bg-orange-600 py-2.5 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
                  >
                    Ask Genie to Preview & Checkout
                  </button>
                </div>
              )
            ) : orders.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center text-stone-400">
                <Clock className="mb-2 h-10 w-10 opacity-30" />
                <p className="text-sm font-medium text-stone-500">No orders yet</p>
              </div>
            ) : (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={loadWorkspace}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-stone-500 hover:text-stone-800"
                >
                  <RefreshCw className="h-3 w-3" /> Refresh orders
                </button>
                {orders.map((ord) => (
                  <LiveOrderCard
                    key={ord.id}
                    initialOrder={ord}
                    onOrderUpdated={(updated) =>
                      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)))
                    }
                  />
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>

      <McpConnectDialog open={showMcp} onClose={() => setShowMcp(false)} token={token} />
      <GroupOrderDialog
        open={showGroup}
        onClose={() => setShowGroup(false)}
        user={user}
        cartRestaurantId={cart?.restaurant?.id}
        onImported={(importedCart, groupTitle) => {
          setCart(importedCart);
          setSideTab('cart');
          sendMessage(`I just imported our group order "${groupTitle}" into my cart. Please preview the order so we can confirm.`);
        }}
      />
      <ProfileDialog
        open={showProfile}
        onClose={() => setShowProfile(false)}
        user={user}
        onSaved={(updated) => {
          setUser(updated);
          loadWorkspace();
        }}
      />
    </div>
  );
}
