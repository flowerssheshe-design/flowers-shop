import { describe, expect, it } from "vitest";
import { regularNudgeText, requestReplyText, thankYouList, thankYouText, whatsAppLink } from "@/lib/stock-requests";

const r = { customer_name: "דנה כהן", product_title: "זר ליליות", qty: 1 };

describe("quick WhatsApp answers (stock plan §5.6)", () => {
  it("one text per answer, by first name", () => {
    expect(requestReplyText(r, "yes")).toContain("היי דנה,");
    expect(requestReplyText(r, "yes")).toContain("יש זר ליליות בשבילך");
    expect(requestReplyText({ ...r, qty: 2 }, "yes")).toContain("2 × זר ליליות");
    expect(requestReplyText(r, "other")).toContain("זר דומה");
    expect(requestReplyText(r, "next")).toContain("לשישי הבא");
    expect(requestReplyText(r, "no")).toContain("מצטערים");
  });

  it("an Israeli phone becomes an international wa.me link with the text", () => {
    const link = whatsAppLink("050-123-4567", "שלום");
    expect(link).toBe(`https://wa.me/972501234567?text=${encodeURIComponent("שלום")}`);
    expect(regularNudgeText("יוסי לוי")).toContain("היי יוסי,");
  });

  it("the reminder is an advertisement: label first, sender, and how to stop", () => {
    const text = regularNudgeText("יוסי לוי", "לתת מהלב, רחוב 1, 050-1234567");
    expect(text).toMatch(/^פרסומת\n/);
    expect(text).toContain("לתת מהלב, רחוב 1, 050-1234567");
    expect(text).toContain('השיבו "הסר"');
  });
});

describe("thank-you list (plan 5.6)", () => {
  it("one line per phone, only delivered or approved orders", () => {
    const list = thankYouList([
      { customer_name: "דנה כהן", customer_phone: "050-1234567", status: "completed" },
      { customer_name: "דנה", customer_phone: "0501234567", status: "approved" },
      { customer_name: "רון", customer_phone: "0529999999", status: "cancelled" },
      { customer_name: "מיכל", customer_phone: "0541111111", status: "pending_payment" },
      { customer_name: "יוסי", customer_phone: "0532222222", status: "approved" },
      { customer_name: "נועה", customer_phone: "0583333333", status: "archived" },
    ]);
    expect(list.map((c) => c.name)).toEqual(["דנה כהן", "יוסי", "נועה"]);
  });
  it("the text greets by first name and only thanks (an invite would be an advertisement)", () => {
    expect(thankYouText("דנה כהן")).toMatch(/^היי דנה, תודה/);
    expect(thankYouText("דנה כהן")).not.toMatch(/להזמין|לשישי הבא/);
  });
});
