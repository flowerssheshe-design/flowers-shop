import { MessageCircle, Phone } from "lucide-react";
import { telLink, whatsappLink } from "@/lib/staff/work/links";

const ICON = "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-accent active:opacity-70";

/** Call and WhatsApp, as two quiet icons. `text`: a message that is ready to send. */
export function ContactIcons({ name, phone, text }: { name: string; phone: string; text?: string }) {
  const wa = whatsappLink(phone, text);
  return (
    <span className="flex shrink-0">
      <a href={telLink(phone)} aria-label={`להתקשר ל${name}`} className={ICON}>
        <Phone className="h-5 w-5" aria-hidden="true" />
      </a>
      {wa && (
        <a href={wa} target="_blank" rel="noopener noreferrer" aria-label={`וואטסאפ ל${name}`} className={ICON}>
          <MessageCircle className="h-5 w-5" aria-hidden="true" />
        </a>
      )}
    </span>
  );
}
