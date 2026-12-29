"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Check, CheckCheck, RefreshCw, Send, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toaster";
import { cn } from "@/lib/utils";
import { Card, EmptyState, ErrorState, Loading, api, formatDateTime } from "./ui";

type Conversation = {
  phone: string;
  name: string | null;
  last: string;
  lastAt: string;
  lastDirection: "in" | "out";
  unread: number;
  lastInboundAt: string | null;
};

type Message = {
  id: string;
  direction: "in" | "out";
  body: string | null;
  status: string | null;
  error: string | null;
  created_at: string;
};

/** 972501234567 → 050-123-4567 for display. */
function localPhone(intl: string): string {
  const d = intl.startsWith("972") ? "0" + intl.slice(3) : intl;
  return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : d;
}

export function WhatsAppInbox({ configured }: { configured: boolean }) {
  const [list, setList] = useState<Conversation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Conversation | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await api<{ conversations: Conversation[] }>("/api/staff/marketing/whatsapp/inbox");
      setList(data.conversations);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (open) {
    return (
      <Thread
        conv={open}
        configured={configured}
        onBack={() => {
          setOpen(null);
          void load();
        }}
      />
    );
  }
  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!list) return <Loading />;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">הודעות שלקוחות שלחו למספר העסק.</p>
        <Button variant="outline" size="sm" className="min-h-11 gap-1" onClick={() => void load()}>
          <RefreshCw className="h-4 w-4" aria-hidden />
          רענון
        </Button>
      </div>
      {list.length === 0 ? (
        <EmptyState title="עוד אין הודעות">
          כשלקוח ישלח הודעה למספר הוואטסאפ של העסק, היא תופיע כאן ותוכלו לענות לו מכאן.
        </EmptyState>
      ) : (
        <Card className="divide-y p-0">
          {list.map((c) => (
            <button
              key={c.phone}
              type="button"
              onClick={() => setOpen(c)}
              className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-start hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className={cn("truncate", c.unread > 0 && "font-semibold")}>
                    {c.name ?? <bdi dir="ltr">{localPhone(c.phone)}</bdi>}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">{formatDateTime(c.lastAt)}</span>
                </div>
                <p className="truncate text-sm text-muted-foreground">
                  {c.lastDirection === "out" && "את/ה: "}
                  {c.last}
                </p>
              </div>
              {c.unread > 0 && (
                <span
                  className="flex h-6 min-w-6 items-center justify-center rounded-full bg-success px-1.5 text-xs font-semibold text-white"
                  aria-label={`${c.unread} הודעות שלא נקראו`}
                >
                  {c.unread}
                </span>
              )}
            </button>
          ))}
        </Card>
      )}
    </div>
  );
}

function StatusIcon({ m }: { m: Message }) {
  if (m.direction !== "out") return null;
  if (m.status === "failed")
    return (
      <span title={m.error ?? "לא נמסרה"} className="inline-flex items-center gap-1 text-attention-ink">
        <TriangleAlert className="h-3.5 w-3.5" aria-hidden />
        לא נמסרה
      </span>
    );
  if (m.status === "read") return <CheckCheck className="h-4 w-4 text-muted-foreground" aria-label="נקראה" />;
  if (m.status === "delivered") return <CheckCheck className="h-4 w-4" aria-label="נמסרה" />;
  return <Check className="h-4 w-4" aria-label="נשלחה" />;
}

function Thread({ conv, configured, onBack }: { conv: Conversation; configured: boolean; onBack: () => void }) {
  const { toast } = useToast();
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [canReply, setCanReply] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await api<{ messages: Message[]; canReply: boolean }>(
        `/api/staff/marketing/whatsapp/inbox?phone=${encodeURIComponent(conv.phone)}`,
      );
      setMessages(data.messages);
      setCanReply(data.canReply);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [conv.phone]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setSending(true);
    try {
      const data = await api<{ message: Message }>("/api/staff/marketing/whatsapp/inbox", {
        method: "POST",
        json: { phone: conv.phone, text },
      });
      setMessages((m) => [...(m ?? []), data.message]);
      setText("");
    } catch (err) {
      toast({ title: (err as Error).message, variant: "error" });
      void load();
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" className="min-h-11 gap-1" onClick={onBack}>
          <ArrowRight className="h-4 w-4" aria-hidden />
          כל השיחות
        </Button>
        <div className="min-w-0">
          <p className="truncate font-semibold">{conv.name ?? "לקוח/ה"}</p>
          <p className="text-xs text-muted-foreground">
            <bdi dir="ltr">{localPhone(conv.phone)}</bdi>
          </p>
        </div>
      </div>

      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !messages ? (
        <Loading />
      ) : (
        <Card className="max-h-[60vh] space-y-2 overflow-y-auto bg-[#efeae2] p-3">
          {messages.map((m) => (
            <div key={m.id} className={cn("flex", m.direction === "out" ? "justify-start" : "justify-end")}>
              <div
                className={cn(
                  "max-w-[85%] rounded-lg px-3 py-2 text-sm shadow-sm",
                  m.direction === "out" ? "bg-[#dcf8c6]" : "bg-white",
                )}
              >
                <p className="whitespace-pre-wrap break-words">{m.body}</p>
                <div className="mt-1 flex items-center justify-end gap-1 text-[11px] text-muted-foreground">
                  <span>{formatDateTime(m.created_at)}</span>
                  <StatusIcon m={m} />
                </div>
              </div>
            </div>
          ))}
          <div ref={bottom} />
        </Card>
      )}

      {!configured ? (
        <p className="text-sm text-muted-foreground">וואטסאפ עוד לא מחובר, ולכן אי אפשר לענות מכאן.</p>
      ) : canReply ? (
        <form onSubmit={send} className="flex items-end gap-2">
          <label htmlFor="wa-reply" className="sr-only">
            תשובה
          </label>
          <Textarea
            id="wa-reply"
            rows={2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={4096}
            placeholder="כתבו תשובה…"
            className="flex-1"
          />
          <Button type="submit" disabled={sending || !text.trim()} className="min-h-11 gap-1">
            <Send className="h-4 w-4" aria-hidden />
            {sending ? "שולח…" : "שליחה"}
          </Button>
        </form>
      ) : (
        <p className="rounded-lg bg-muted p-3 text-sm">
          עברו יותר מ-24 שעות מההודעה האחרונה של הלקוח, ולכן WhatsApp מתיר לשלוח לו רק תבנית מאושרת (בלשונית
          &quot;שליחה&quot;).
        </p>
      )}
    </div>
  );
}
