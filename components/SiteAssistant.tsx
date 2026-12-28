import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { Bot, Mic, MicOff, Send, Sparkles, Volume2, VolumeX, X } from "lucide-react";

/**
 * Floating Voice & Text AI Site / Admin Assistant.
 *
 * A dependency-free helper that answers common questions about Panda Draft
 * Studio 2.0 and the Admin Panel, with:
 *  - typed chat,
 *  - microphone voice input via the browser `SpeechRecognition` API (when available),
 *  - voice read-aloud via `speechSynthesis`,
 *  - clickable navigation shortcuts.
 *
 * It works entirely client-side so it never blocks on the backend.
 */

interface AssistantAction {
  label: string;
  to: string;
}

interface AssistantReply {
  text: string;
  actions?: AssistantAction[];
}

const QUICK_PROMPTS: string[] = [
  "How do I turn Automatic mode on?",
  "How do I add a custom social platform?",
  "Where do I edit the footer?",
  "How do I upload a 3D car model?",
  "How do I add an AI model?",
];

/* -------------------------------------------------------------------------- */
/*  Knowledge base — keyword-scored canned answers                            */
/* -------------------------------------------------------------------------- */

const KB: Array<{ keywords: string[]; reply: AssistantReply }> = [
  {
    keywords: ["automatic", "auto mode", "operation mode", "manual mode", "mode switch", "autopilot"],
    reply: {
      text: "Open Social Automation and use the Operation Mode toggle at the top. Automatic (Default) runs prompt generation, video rendering, publishing, replies and drip commenting hands-free. Manual routes new work into Pending Approval. Switching to Manual also raises an admin warning alert.",
      actions: [
        { label: "Open Social Automation", to: "/social" },
        { label: "Admin Alerts", to: "/admin" },
      ],
    },
  },
  {
    keywords: ["custom social", "custom platform", "linkedin", "facebook", "pinterest", "threads", "telegram", "webhook", "zapier", "n8n"],
    reply: {
      text: "In Social Automation → Social Accounts, click “Add Custom Social Platform”. Give it a name and choose Bearer token + endpoints, a Webhook URL (Make/Zapier/n8n), or OAuth 2.0. Tokens are encrypted at rest with AES-256-GCM. Admins can also manage platform definitions from the Admin Panel → Social & Videos tab.",
      actions: [{ label: "Add a custom platform", to: "/social" }],
    },
  },
  {
    keywords: ["footer", "legal", "privacy", "terms", "support email", "copyright", "business name"],
    reply: {
      text: "Administrators can edit the footer brand text, support email, business name/address, copyright line, footer links and the Privacy, Terms, Refund and Cookie policies in Admin Panel → Footer & Legal. The Admin Alert Email field lives there too.",
      actions: [{ label: "Open Footer & Legal", to: "/admin" }],
    },
  },
  {
    keywords: ["ai model", "add model", "failover", "quota", "daily limit", "429", "midnight reset"],
    reply: {
      text: "AI models live in Admin Panel → AI Models. Pre-loaded render and video models are seeded automatically; use “+ Add My Own AI Model” to add a custom one. The failover router tracks each model's requestsToday and dailyLimit, switches to the next active model on a 429 or quota hit, and the 00:00 cron resets every quota.",
      actions: [{ label: "Open AI Models", to: "/admin" }],
    },
  },
  {
    keywords: ["alert", "notification", "bell", "email alert", "exhausted"],
    reply: {
      text: "System alerts appear in the Navbar bell badge, the Admin Panel banner/drawer, and the Social page banner. High/warning events (AI quota exhausted, switched to Manual, expired tokens) also email the Admin Alert Email. Open the Alert Center from the Admin Panel to mark as read or clear all.",
      actions: [{ label: "Open Alert Center", to: "/admin" }],
    },
  },
  {
    keywords: ["car", "engine", "dismantle", "mechanic", "exploded", "x-ray", "xray", "3d model", "glb", "gltf", "obj"],
    reply: {
      text: "Open the Student Mechanic Lab. Click any part to unbolt/inspect it, pick a subsystem filter, drag Exploded View (0–100%) to separate selected sub-components, or toggle X-Ray to see internals. You can also upload a car/engine photo or load a .glb/.gltf/.obj model.",
      actions: [{ label: "Open Mechanic Lab", to: "/mechanic" }],
    },
  },
  {
    keywords: ["house", "walkthrough", "walk", "wasd", "video director", "negative prompt", "exclude"],
    reply: {
      text: "Open the 3D House Walkthrough Studio. Walk at eye level with WASD/arrows and a crouch view, drag to look around, then use the AI Video Director to write a custom prompt and a Negative/Exclude prompt so unwanted elements are stripped from the showcase video.",
      actions: [{ label: "Open House Studio", to: "/studio" }],
    },
  },
  {
    keywords: ["admin", "panel", "tabs", "manage", "users", "project", "feature"],
    reply: {
      text: "The Admin Panel has 7 tabs: Overview & Admins, Projects & Community, AI Models, Social & Videos, Payments & Plans, Security & Moderation, and Footer & Legal — plus the 3D Warehouse Manager. Signing in with the Super Admin account (damaperris396@gmail.com) unlocks /admin immediately. Every admin action is RBAC-checked server-side.",
      actions: [{ label: "Open Admin Panel", to: "/admin" }],
    },
  },
  {
    keywords: ["upload video", "test video", "sample video", "device upload", "mp4", "webm"],
    reply: {
      text: "Social Automation pre-seeds 5 real, playable MP4 test videos (Sample Test Video #1–#5) for immediate testing. Use “Upload Video from Device” to add your own MP4, WEBM or MOV clip to the scheduling library.",
      actions: [{ label: "Go to Videos", to: "/social" }],
    },
  },
  {
    keywords: ["delete account", "gdpr", "data deletion", "privacy data"],
    reply: {
      text: "You can erase your account and all data from Social Automation → Automation Settings → “Delete My Account & All Data” (type DELETE to confirm). Admins can also permanently delete users and their cloud files from the Admin Panel → Overview & Admins.",
      actions: [{ label: "Open Settings", to: "/social" }],
    },
  },
  {
    keywords: ["cookie", "consent", "age", "18", "underage"],
    reply: {
      text: "Panda Draft shows a cookie consent banner and age-gated registration confirmation (13+ or with parental consent). Your choice is remembered locally and nothing is shared with third parties.",
    },
  },
];

const FALLBACK: AssistantReply = {
  text: "I can help with Panda Draft Studio 2.0! Ask me about Automatic vs. Manual mode, the Mechanic Lab, the House Walkthrough & AI Video Director, the 3D Model Warehouse, AI model failover, the Admin Panel, custom social platforms, alerts, or footer/legal settings.",
  actions: [
    { label: "Studio Home", to: "/" },
    { label: "Mechanic Lab", to: "/mechanic" },
    { label: "House Studio", to: "/studio" },
  ],
};

function answerFor(question: string): AssistantReply {
  const q = question.toLowerCase();
  let best: { score: number; reply: AssistantReply } | null = null;
  for (const entry of KB) {
    let score = 0;
    for (const kw of entry.keywords) {
      if (q.includes(kw)) score += kw.length;
    }
    if (score > 0 && (!best || score > best.score)) {
      best = { score, reply: entry.reply };
    }
  }
  return best?.reply ?? FALLBACK;
}

/* -------------------------------------------------------------------------- */
/*  Component                                                                 */
/* -------------------------------------------------------------------------- */

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  actions?: AssistantAction[];
}

// Minimal typings for the Web Speech APIs (not in all TS libs).
interface SpeechRecognitionLike extends EventTarget {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognition(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export default function SiteAssistant() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      text: "Hi! I'm the Panda Draft Assistant. Ask me anything about the studio, 3D labs, the Model Warehouse or the Admin Panel — type or use the microphone.",
      actions: [
        { label: "Mechanic Lab", to: "/mechanic" },
        { label: "House Studio", to: "/studio" },
      ],
    },
  ]);
  const [listening, setListening] = useState(false);
  const [voiceOut, setVoiceOut] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const canSpeak = useMemo(() => typeof window !== "undefined" && "speechSynthesis" in window, []);
  const speechSupported = useMemo(() => Boolean(getSpeechRecognition()), []);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, open]);

  const speak = useCallback(
    (text: string) => {
      if (!voiceOut || typeof window === "undefined" || !("speechSynthesis" in window)) return;
      try {
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = "en-US";
        utter.rate = 1.02;
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(utter);
      } catch {
        // ignore speech errors
      }
    },
    [voiceOut],
  );

  const respond = useCallback(
    (question: string) => {
      const trimmed = question.trim();
      if (!trimmed) return;
      const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: "user", text: trimmed };
      const reply = answerFor(trimmed);
      const botMsg: ChatMessage = {
        id: `a-${Date.now() + 1}`,
        role: "assistant",
        text: reply.text,
        actions: reply.actions,
      };
      setMessages((current) => [...current, userMsg, botMsg]);
      speak(reply.text);
    },
    [speak],
  );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!input.trim()) return;
    respond(input);
    setInput("");
  };

  const startListening = () => {
    const Ctor = getSpeechRecognition();
    if (!Ctor) return;
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = "en-US";
      rec.interimResults = false;
      rec.continuous = false;
      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript ?? "";
        if (transcript) respond(transcript);
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
    }
  };

  const toggleVoiceOut = () => {
    setVoiceOut((current) => {
      const next = !current;
      if (!next && typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      return next;
    });
  };

  return (
    <>
      {/* Floating launcher */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? "Close assistant" : "Open Panda Draft Assistant"}
        aria-expanded={open}
        className="fixed bottom-5 right-5 z-40 inline-flex size-14 items-center justify-center rounded-full bg-brand text-white shadow-lg shadow-brand/30 studio-transition hover:bg-brand-hover"
      >
        {open ? <X className="size-6" aria-hidden="true" /> : <Sparkles className="size-6" aria-hidden="true" />}
      </button>

      {open ? (
        <section
          role="dialog"
          aria-label="Panda Draft Assistant"
          className="fixed bottom-24 right-5 z-40 flex max-h-[560px] w-[min(380px,calc(100vw-2.5rem))] flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-2xl"
        >
          <header className="flex items-center justify-between gap-2 border-b border-line bg-workspace px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="inline-flex size-8 items-center justify-center rounded-lg bg-brand-soft text-brand">
                <Bot className="size-4" aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-semibold text-ink">Panda Draft Assistant</p>
                <p className="text-[11px] text-ink-muted">Site &amp; Admin helper</p>
              </div>
            </div>
            {canSpeak ? (
              <button
                type="button"
                onClick={toggleVoiceOut}
                aria-label={voiceOut ? "Mute voice replies" : "Read replies aloud"}
                aria-pressed={voiceOut}
                className={[
                  "inline-flex size-8 items-center justify-center rounded-lg studio-transition",
                  voiceOut ? "bg-brand text-white" : "text-ink-muted hover:bg-white hover:text-ink",
                ].join(" ")}
              >
                {voiceOut ? <Volume2 className="size-4" aria-hidden="true" /> : <VolumeX className="size-4" aria-hidden="true" />}
              </button>
            ) : null}
          </header>

          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
            {messages.map((msg) => (
              <div key={msg.id} className={msg.role === "user" ? "flex justify-end" : "flex justify-start"}>
                <div
                  className={[
                    "max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-5",
                    msg.role === "user" ? "bg-brand text-white" : "bg-workspace text-ink",
                  ].join(" ")}
                >
                  <p>{msg.text}</p>
                  {msg.actions && msg.actions.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {msg.actions.map((action) => (
                        <Link
                          key={action.to + action.label}
                          to={action.to}
                          onClick={() => setOpen(false)}
                          className="inline-flex h-7 items-center rounded-lg border border-brand/30 bg-white px-2.5 text-[11px] font-semibold text-brand studio-transition hover:bg-brand-soft"
                        >
                          {action.label}
                        </Link>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            ))}

            <div className="flex flex-wrap gap-1.5 pt-1">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => respond(prompt)}
                  className="inline-flex h-7 items-center rounded-full border border-line bg-white px-2.5 text-[11px] font-medium text-ink-muted studio-transition hover:border-brand/40 hover:text-ink"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={submit} className="flex items-center gap-2 border-t border-line px-3 py-2.5">
            {speechSupported ? (
              <button
                type="button"
                onClick={startListening}
                aria-label={listening ? "Stop listening" : "Start voice input"}
                aria-pressed={listening}
                className={[
                  "inline-flex size-9 shrink-0 items-center justify-center rounded-lg studio-transition",
                  listening ? "bg-danger text-white" : "bg-workspace text-ink-muted hover:text-ink",
                ].join(" ")}
              >
                {listening ? <MicOff className="size-4" aria-hidden="true" /> : <Mic className="size-4" aria-hidden="true" />}
              </button>
            ) : null}
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask a question…"
              aria-label="Ask the assistant"
              className="studio-input h-9 flex-1 text-sm"
            />
            <button
              type="submit"
              disabled={!input.trim()}
              aria-label="Send message"
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand text-white studio-transition hover:bg-brand-hover disabled:opacity-40"
            >
              <Send className="size-4" aria-hidden="true" />
            </button>
          </form>
        </section>
      ) : null}
    </>
  );
}
