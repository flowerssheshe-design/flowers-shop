import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { canReplyFreely, lowerStatuses, messageText, parseWebhook, verifySignature } from "./whatsapp-webhook";

const SECRET = "test-secret";
const sign = (body: string) => "sha256=" + createHmac("sha256", SECRET).update(body).digest("hex");

describe("verifySignature", () => {
  const body = JSON.stringify({ hello: "עולם" });
  it("accepts a correct signature", () => {
    expect(verifySignature(body, sign(body), SECRET)).toBe(true);
  });
  it("rejects a tampered body, a wrong secret, or a missing header", () => {
    expect(verifySignature(body + " ", sign(body), SECRET)).toBe(false);
    expect(verifySignature(body, sign(body), "other")).toBe(false);
    expect(verifySignature(body, null, SECRET)).toBe(false);
    expect(verifySignature(body, "sha256=zz", SECRET)).toBe(false);
    expect(verifySignature(body, sign(body), "")).toBe(false);
  });
});

const payload = {
  object: "whatsapp_business_account",
  entry: [
    {
      id: "1527435369289037",
      changes: [
        {
          field: "messages",
          value: {
            messaging_product: "whatsapp",
            contacts: [{ wa_id: "972501234567", profile: { name: "שרה" } }],
            messages: [
              { from: "972501234567", id: "wamid.A", timestamp: "1764590400", type: "text", text: { body: "יש זרים לשישי?" } },
              { from: "972501234567", id: "wamid.B", timestamp: "1764590460", type: "image", image: { caption: "כזה" } },
            ],
            statuses: [
              { id: "wamid.OUT", status: "read", timestamp: "1764590500", recipient_id: "972501234567" },
              { id: "wamid.BAD", status: "failed", timestamp: "1764590500", errors: [{ code: 131026, title: "Message undeliverable" }] },
              { id: "wamid.X", status: "deleted" },
            ],
          },
        },
      ],
    },
  ],
};

describe("parseWebhook", () => {
  it("extracts inbound messages with the sender's name", () => {
    const { messages } = parseWebhook(payload);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toMatchObject({
      waMessageId: "wamid.A",
      phone: "972501234567",
      profileName: "שרה",
      body: "יש זרים לשישי?",
      createdAt: "2025-12-01T12:00:00.000Z",
    });
    expect(messages[1].body).toBe("📷 תמונה: כזה");
  });
  it("extracts known delivery statuses and their errors", () => {
    const { statuses } = parseWebhook(payload);
    expect(statuses.map((s) => s.status)).toEqual(["read", "failed"]);
    expect(statuses[1].error).toBe("Message undeliverable");
  });
  it("ignores other objects and malformed bodies", () => {
    expect(parseWebhook({ object: "page", entry: [] })).toEqual({ messages: [], statuses: [] });
    expect(parseWebhook(null)).toEqual({ messages: [], statuses: [] });
  });
});

describe("helpers", () => {
  it("never moves a status backwards", () => {
    expect(lowerStatuses("delivered")).toEqual(["sent"]);
    expect(lowerStatuses("read")).toEqual(["sent", "delivered"]);
    expect(lowerStatuses("sent")).toEqual([]);
  });
  it("reads button and interactive replies", () => {
    expect(messageText({ type: "button", button: { text: "כן" } })).toBe("כן");
    expect(messageText({ type: "interactive", interactive: { list_reply: { title: "זר גדול" } } })).toBe("זר גדול");
  });
  it("allows a free reply only within 24 hours", () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    expect(canReplyFreely("2026-12-01T00:00:00Z", now)).toBe(true);
    expect(canReplyFreely("2026-11-30T11:00:00Z", now)).toBe(false);
    expect(canReplyFreely(null, now)).toBe(false);
  });
});
