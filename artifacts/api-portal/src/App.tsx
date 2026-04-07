import { useState, useEffect, useCallback } from "react";

const bg = "hsl(222,47%,11%)";
const bgCard = "hsl(222,42%,15%)";
const bgCode = "hsl(222,40%,9%)";
const border = "hsla(214,32%,50%,0.18)";
const textPrimary = "hsl(210,40%,96%)";
const textMuted = "hsl(215,20%,60%)";
const textCode = "hsl(210,40%,90%)";

const MODELS = [
  { id: "gpt-5.2", provider: "OpenAI" },
  { id: "gpt-5-mini", provider: "OpenAI" },
  { id: "gpt-5-nano", provider: "OpenAI" },
  { id: "o4-mini", provider: "OpenAI" },
  { id: "o3", provider: "OpenAI" },
  { id: "claude-opus-4-6", provider: "Anthropic" },
  { id: "claude-sonnet-4-6", provider: "Anthropic" },
  { id: "claude-haiku-4-5", provider: "Anthropic" },
];

const ENDPOINTS = [
  {
    method: "GET",
    path: "/v1/models",
    type: "Both",
    description: "List all available models (OpenAI + Anthropic).",
  },
  {
    method: "POST",
    path: "/v1/chat/completions",
    type: "OpenAI",
    description: "OpenAI-compatible chat completion. Routes to OpenAI or Anthropic based on model prefix.",
  },
  {
    method: "POST",
    path: "/v1/messages",
    type: "Anthropic",
    description: "Anthropic Messages native API format. Supports Claude and OpenAI models.",
  },
];

const SETUP_STEPS = [
  {
    num: 1,
    title: "Open CherryStudio Settings",
    desc: "Launch CherryStudio and navigate to Settings → Models.",
  },
  {
    num: 2,
    title: "Add a Provider",
    desc: "Click \"Add Provider\" and select either OpenAI or Anthropic as the provider type. Both formats are supported.",
  },
  {
    num: 3,
    title: "Enter Base URL & Key",
    desc: "Set the Base URL to your deployment origin (shown above). Enter your PROXY_API_KEY as the API Key.",
  },
  {
    num: 4,
    title: "Select a Model",
    desc: "Pick any model from the list above. Routing is automatic — no extra configuration needed.",
  },
];

function Badge({ type }: { type: string }) {
  const colors: Record<string, { bg: string; color: string }> = {
    OpenAI: { bg: "hsla(213,90%,60%,0.15)", color: "hsl(213,90%,70%)" },
    Anthropic: { bg: "hsla(25,90%,55%,0.15)", color: "hsl(25,90%,65%)" },
    Both: { bg: "hsla(215,15%,50%,0.2)", color: textMuted },
  };
  const c = colors[type] ?? colors["Both"];
  return (
    <span
      style={{
        background: c.bg,
        color: c.color,
        borderRadius: 4,
        padding: "2px 8px",
        fontSize: 11,
        fontWeight: 600,
        letterSpacing: "0.04em",
        whiteSpace: "nowrap",
      }}
    >
      {type}
    </span>
  );
}

function MethodBadge({ method }: { method: string }) {
  const color = method === "GET" ? "hsl(145,60%,55%)" : "hsl(265,70%,70%)";
  const bg = method === "GET" ? "hsla(145,60%,55%,0.13)" : "hsla(265,70%,70%,0.13)";
  return (
    <span
      style={{
        background: bg,
        color,
        borderRadius: 4,
        padding: "2px 8px",
        fontSize: 11,
        fontWeight: 700,
        fontFamily: "Menlo, monospace",
        minWidth: 44,
        textAlign: "center",
        display: "inline-block",
      }}
    >
      {method}
    </span>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  const copy = useCallback(() => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      });
    } else {
      const el = document.createElement("textarea");
      el.value = text;
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }, [text]);

  return (
    <button
      onClick={copy}
      style={{
        background: copied ? "hsla(145,60%,55%,0.18)" : "hsla(215,15%,50%,0.18)",
        color: copied ? "hsl(145,60%,65%)" : textMuted,
        border: `1px solid ${border}`,
        borderRadius: 6,
        padding: "4px 12px",
        fontSize: 12,
        fontWeight: 500,
        cursor: "pointer",
        transition: "all 0.15s",
        whiteSpace: "nowrap",
        flexShrink: 0,
      }}
    >
      {copied ? "Copied!" : "Copy"}
    </button>
  );
}

function StatusDot({ online }: { online: boolean | null }) {
  if (online === null) {
    return (
      <span
        style={{
          width: 8,
          height: 8,
          borderRadius: "50%",
          background: "hsl(215,20%,45%)",
          display: "inline-block",
          marginRight: 6,
        }}
      />
    );
  }
  const color = online ? "hsl(145,60%,55%)" : "hsl(0,70%,60%)";
  return (
    <span style={{ position: "relative", display: "inline-flex", alignItems: "center", marginRight: 6 }}>
      <span
        style={{
          width: 8,
          height: 8,
          borderRadius: "50%",
          background: color,
          display: "inline-block",
          position: "relative",
          zIndex: 1,
        }}
      />
      {online && (
        <span
          style={{
            position: "absolute",
            width: 16,
            height: 16,
            borderRadius: "50%",
            background: "hsla(145,60%,55%,0.3)",
            animation: "ping 1.5s ease-in-out infinite",
            left: -4,
            top: -4,
          }}
        />
      )}
    </span>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 32 }}>
      <h2
        style={{
          fontSize: 14,
          fontWeight: 600,
          color: textMuted,
          letterSpacing: "0.08em",
          textTransform: "uppercase",
          marginBottom: 14,
          margin: "0 0 14px",
        }}
      >
        {title}
      </h2>
      {children}
    </div>
  );
}

function Card({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div
      style={{
        background: bgCard,
        border: `1px solid ${border}`,
        borderRadius: 12,
        padding: "16px 20px",
        ...style,
      }}
    >
      {children}
    </div>
  );
}

export default function App() {
  const [online, setOnline] = useState<boolean | null>(null);
  const baseUrl = window.location.origin;

  useEffect(() => {
    const check = () => {
      fetch(`${baseUrl}/api/healthz`)
        .then((r) => setOnline(r.ok))
        .catch(() => setOnline(false));
    };
    check();
    const id = setInterval(check, 15000);
    return () => clearInterval(id);
  }, [baseUrl]);

  const curlExample = `curl ${baseUrl}/v1/chat/completions \\
  -H "Authorization: Bearer YOUR_PROXY_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "claude-sonnet-4-6",
    "messages": [{"role": "user", "content": "Hello!"}],
    "stream": false
  }'`;

  return (
    <div
      style={{
        minHeight: "100vh",
        background: bg,
        color: textPrimary,
        fontFamily: "'Inter', -apple-system, sans-serif",
        fontSize: 14,
        lineHeight: 1.6,
      }}
    >
      <style>{`
        @keyframes ping {
          0%, 100% { transform: scale(1); opacity: 0.6; }
          50% { transform: scale(1.8); opacity: 0; }
        }
        * { box-sizing: border-box; }
        ::-webkit-scrollbar { width: 6px; }
        ::-webkit-scrollbar-track { background: transparent; }
        ::-webkit-scrollbar-thumb { background: hsla(215,20%,50%,0.3); border-radius: 3px; }
      `}</style>

      {/* Header */}
      <header
        style={{
          borderBottom: `1px solid ${border}`,
          padding: "0 24px",
          height: 60,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          position: "sticky",
          top: 0,
          background: "hsla(222,47%,11%,0.95)",
          backdropFilter: "blur(8px)",
          zIndex: 100,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
            <rect width="28" height="28" rx="7" fill="hsla(213,90%,60%,0.15)" />
            <path d="M7 14h5m4 0h5M14 7v5m0 4v5" stroke="hsl(213,90%,70%)" strokeWidth="2" strokeLinecap="round" />
            <circle cx="14" cy="14" r="2.5" fill="hsl(265,70%,70%)" />
          </svg>
          <span style={{ fontWeight: 700, fontSize: 16, letterSpacing: "-0.01em" }}>AI Proxy API</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", fontSize: 13, color: textMuted }}>
          <StatusDot online={online} />
          {online === null ? "Checking…" : online ? "Online" : "Offline"}
        </div>
      </header>

      <main style={{ maxWidth: 860, margin: "0 auto", padding: "40px 24px 80px" }}>
        {/* Hero */}
        <div style={{ marginBottom: 40 }}>
          <h1 style={{ fontSize: 28, fontWeight: 700, letterSpacing: "-0.02em", margin: "0 0 8px" }}>
            OpenAI + Anthropic Proxy
          </h1>
          <p style={{ color: textMuted, margin: 0, fontSize: 15 }}>
            A single endpoint that routes to both OpenAI and Anthropic — use it with any OpenAI-compatible client.
          </p>
        </div>

        {/* Connection Details */}
        <Section title="Connection Details">
          <Card>
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <span style={{ color: textMuted, minWidth: 96, fontSize: 13 }}>Base URL</span>
                <code
                  style={{
                    background: bgCode,
                    border: `1px solid ${border}`,
                    borderRadius: 6,
                    padding: "4px 10px",
                    fontFamily: "Menlo, monospace",
                    fontSize: 13,
                    color: "hsl(213,90%,75%)",
                    flex: 1,
                    wordBreak: "break-all",
                  }}
                >
                  {baseUrl}
                </code>
                <CopyButton text={baseUrl} />
              </div>
              <div style={{ height: 1, background: border }} />
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <span style={{ color: textMuted, minWidth: 96, fontSize: 13 }}>Auth Header</span>
                <code
                  style={{
                    background: bgCode,
                    border: `1px solid ${border}`,
                    borderRadius: 6,
                    padding: "4px 10px",
                    fontFamily: "Menlo, monospace",
                    fontSize: 13,
                    color: textCode,
                    flex: 1,
                  }}
                >
                  Authorization: Bearer YOUR_PROXY_API_KEY
                </code>
                <CopyButton text="Authorization: Bearer YOUR_PROXY_API_KEY" />
              </div>
            </div>
          </Card>
        </Section>

        {/* API Endpoints */}
        <Section title="API Endpoints">
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {ENDPOINTS.map((ep) => {
              const fullUrl = `${baseUrl}${ep.path}`;
              return (
                <Card key={ep.path}>
                  <div style={{ display: "flex", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                    <MethodBadge method={ep.method} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
                        <code
                          style={{
                            fontFamily: "Menlo, monospace",
                            fontSize: 13,
                            color: textPrimary,
                            wordBreak: "break-all",
                          }}
                        >
                          {fullUrl}
                        </code>
                        <Badge type={ep.type} />
                      </div>
                      <p style={{ margin: 0, color: textMuted, fontSize: 13 }}>{ep.description}</p>
                    </div>
                    <CopyButton text={fullUrl} />
                  </div>
                </Card>
              );
            })}
          </div>
        </Section>

        {/* Available Models */}
        <Section title="Available Models">
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
              gap: 8,
            }}
          >
            {MODELS.map((m) => (
              <Card
                key={m.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "10px 14px",
                }}
              >
                <code style={{ fontFamily: "Menlo, monospace", fontSize: 12, color: textPrimary }}>
                  {m.id}
                </code>
                <Badge type={m.provider} />
              </Card>
            ))}
          </div>
        </Section>

        {/* CherryStudio Setup */}
        <Section title="CherryStudio Setup">
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {SETUP_STEPS.map((step) => (
              <Card
                key={step.num}
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 14,
                  padding: "14px 18px",
                }}
              >
                <div
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: "50%",
                    background: "linear-gradient(135deg, hsl(213,90%,60%), hsl(265,70%,65%))",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontWeight: 700,
                    fontSize: 13,
                    color: "#fff",
                    flexShrink: 0,
                    marginTop: 1,
                  }}
                >
                  {step.num}
                </div>
                <div>
                  <div style={{ fontWeight: 600, marginBottom: 3 }}>{step.title}</div>
                  <div style={{ color: textMuted, fontSize: 13 }}>{step.desc}</div>
                </div>
              </Card>
            ))}
          </div>
        </Section>

        {/* Quick Test */}
        <Section title="Quick Test (curl)">
          <Card style={{ padding: 0 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "10px 16px",
                borderBottom: `1px solid ${border}`,
              }}
            >
              <span style={{ color: textMuted, fontSize: 12, fontWeight: 500 }}>bash</span>
              <CopyButton text={curlExample} />
            </div>
            <pre
              style={{
                margin: 0,
                padding: "16px 20px",
                fontFamily: "Menlo, monospace",
                fontSize: 12.5,
                lineHeight: 1.7,
                color: textCode,
                overflowX: "auto",
                background: bgCode,
                borderRadius: "0 0 12px 12px",
              }}
            >
              <span style={{ color: textMuted }}>$ </span>
              <span style={{ color: "hsl(145,60%,60%)" }}>curl</span>
              <span> {baseUrl}</span>
              <span style={{ color: "hsl(25,90%,65%)" }}>/v1/chat/completions</span>
              {" \\\n  "}
              <span style={{ color: "hsl(213,90%,70%)" }}>-H</span>
              {' "Authorization: Bearer '}
              <span style={{ color: "hsl(265,70%,70%)" }}>YOUR_PROXY_API_KEY</span>
              {'" \\\n  '}
              <span style={{ color: "hsl(213,90%,70%)" }}>-H</span>
              {' "Content-Type: application/json" \\\n  '}
              <span style={{ color: "hsl(213,90%,70%)" }}>-d</span>
              {" '{\n    "}
              <span style={{ color: "hsl(145,60%,60%)" }}>"model"</span>
              {': '}
              <span style={{ color: "hsl(25,90%,65%)" }}>"claude-sonnet-4-6"</span>
              {",\n    "}
              <span style={{ color: "hsl(145,60%,60%)" }}>"messages"</span>
              {': [{'}
              <span style={{ color: "hsl(145,60%,60%)" }}>"role"</span>
              {': '}
              <span style={{ color: "hsl(25,90%,65%)" }}>"user"</span>
              {", "}
              <span style={{ color: "hsl(145,60%,60%)" }}>"content"</span>
              {': '}
              <span style={{ color: "hsl(25,90%,65%)" }}>"Hello!"</span>
              {"}\n    ],\n    "}
              <span style={{ color: "hsl(145,60%,60%)" }}>"stream"</span>
              {": "}
              <span style={{ color: "hsl(265,70%,70%)" }}>false</span>
              {"\n  }'"}
            </pre>
          </Card>
        </Section>

        {/* Footer */}
        <div
          style={{
            borderTop: `1px solid ${border}`,
            paddingTop: 20,
            color: textMuted,
            fontSize: 12,
            display: "flex",
            gap: 16,
            flexWrap: "wrap",
          }}
        >
          <span>Powered by Replit AI Integrations</span>
          <span>·</span>
          <span>OpenAI SDK v6 + Anthropic SDK v0.82</span>
          <span>·</span>
          <span>Express 5 · TypeScript</span>
        </div>
      </main>
    </div>
  );
}
