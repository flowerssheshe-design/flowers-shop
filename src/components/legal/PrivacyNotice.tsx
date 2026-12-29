import { PRIVACY_PATH, SHOP_NAME, TERMS_PATH } from "@/lib/shop";
import { cn } from "@/lib/utils";

const TEXT = {
  order: `הפרטים נשמרים אצל "${SHOP_NAME}" כדי להכין ולמסור את ההזמנה. לא חייבים למסור אותם, אבל בלעדיהם אי אפשר להזמין.`,
  signup: `הפרטים נשמרים אצל "${SHOP_NAME}" כדי לנהל את החשבון וההזמנות. לא חייבים להירשם, אפשר להזמין גם בלי חשבון.`,
  request: `השם והטלפון נשמרים אצל "${SHOP_NAME}" רק כדי לחזור אליכם לגבי הבקשה.`,
} as const;

/**
 * What happens with the details, next to the form that asks for them (סעיף 11
 * לחוק הגנת הפרטיות). Links open in a new tab, so nothing typed is lost.
 * `part`: only the terms (by the order's button) or only the privacy text.
 */
export function PrivacyNotice({ use, part, className }: { use: keyof typeof TEXT; part?: "terms" | "privacy"; className?: string }) {
  const link = "font-medium text-foreground underline underline-offset-2 hover:text-primary";
  return (
    <p className={cn("text-center text-xs leading-relaxed text-muted-foreground", className)}>
      {use === "order" && part !== "privacy" && (
        <>
          בשליחה אתם מאשרים את{" "}
          <a href={TERMS_PATH} target="_blank" rel="noopener" className={link}>
            תנאי ההזמנה והביטול
          </a>
          .{" "}
        </>
      )}
      {part !== "terms" && (
        <>
          {TEXT[use]}{" "}
          <a href={PRIVACY_PATH} target="_blank" rel="noopener" className={link}>
            עוד על פרטיות
          </a>
        </>
      )}
    </p>
  );
}
