import type { Metadata } from "next";
import Link from "next/link";
import { Banknote, CircleX, HeartHandshake, Info, Mail, MessageCircle, Phone, ShoppingBag, Store, Truck } from "lucide-react";
import { LegalPage, LegalSection, SellerTable } from "@/components/legal/LegalPage";
import { getSessionUser } from "@/lib/auth";
import { getServerSettings } from "@/lib/settings-server";
import { ACCESSIBILITY_PATH, CANCEL_TEXT, PRIVACY_PATH, SHOP_NAME, TERMS_PATH, cancelLinks, sellerDetails } from "@/lib/shop";
import { formatILS } from "@/lib/utils";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `תנאי הזמנה, משלוח וביטול | ${SHOP_NAME}`,
  description: "איך מזמינים, כמה עולה המשלוח, איך מבטלים הזמנה ומה עושים אם משהו לא היה בסדר.",
};

const CANCEL_ICON = { whatsapp: MessageCircle, phone: Phone, email: Mail };

export default async function TermsPage() {
  const [settings, user] = await Promise.all([getServerSettings(), getSessionUser()]);
  const threshold = settings.club_discount_threshold;
  const percent = settings.member_discount_percent;

  return (
    <LegalPage
      path={TERMS_PATH}
      title="תנאי הזמנה"
      intro="ככה זה עובד אצלנו: הזמנה, תשלום, קבלת הזר וביטול."
      user={user}
      facts={[
        {
          icon: Truck,
          title: "משלוח",
          text: `בתוך ירוחם בלבד, ${settings.delivery_fee > 0 ? `${formatILS(settings.delivery_fee)} להזמנה` : "בלי תשלום נוסף"}`,
          href: "#delivery",
        },
        { icon: Store, title: "איסוף עצמי", text: `בלי תשלום נוסף, ביום שישי ${settings.pickup_hours}`, href: "#delivery" },
        { icon: Banknote, title: "תשלום", text: "בביט, או במזומן כשאוספים", href: "#payment" },
        { icon: CircleX, title: "ביטול", text: "בלי עלות כל עוד ההזמנה לא אושרה", href: "#cancel" },
      ]}
    >
      <LegalSection id="seller" icon={HeartHandshake} title="ממי אתם קונים">
        <SellerTable details={sellerDetails(settings)} />
      </LegalSection>

      <LegalSection id="order" icon={ShoppingBag} title="ההזמנה">
        <ul>
          <li>בוחרים זרים, בוחרים לאיזה יום שישי, וממלאים פרטים. לפני השליחה רואים את כל המחיר.</li>
          <li>אחרי השליחה ההזמנה מחכה לאישור שלנו. הזמנה לאיסוף עם תשלום במזומן מאושרת מיד.</li>
          <li>הפרחים טבעיים, והתמונות הן להמחשה. הגוון, הגודל או פרח בודד יכולים להיות קצת שונים.</li>
          <li>
            אם הזר שהזמנתם לא יהיה זמין, נדבר איתכם. לא נחליף זר בלי שתסכימו, ואם לא תרצו זר אחר תקבלו את כל הכסף בחזרה.
          </li>
          <li>מתחת לגיל 18? בקשו מהורה לאשר את ההזמנה.</li>
        </ul>
      </LegalSection>

      <LegalSection id="payment" icon={Banknote} title="מחיר ותשלום">
        <ul>
          <li>המחירים בשקלים. המחיר שמחייב הוא זה שמופיע בסיכום ההזמנה לפני השליחה, כולל המשלוח.</li>
          <li>משלמים בביט, או במזומן כשאוספים. אמצעי התשלום הזמינים מופיעים בהזמנה. אנחנו לא מקבלים ולא שומרים פרטי אשראי.</li>
          {percent > 0 && threshold > 0 && (
            <li>
              הנחת לקוח קבוע: {percent}% למי שיש לו חשבון באתר, אחרי {threshold} הזמנות שהושלמו. ההנחה יורדת לבד בסיכום ההזמנה.
              אם נשנה או נסיים את ההטבה, נודיע מראש כמו שהחוק דורש.
            </li>
          )}
        </ul>
      </LegalSection>

      <LegalSection id="delivery" icon={Truck} title="משלוח ואיסוף">
        <ul>
          <li>הזרים מוכנים ביום שישי שבחרתם בהזמנה.</li>
          <li>משלוח: בתוך ירוחם בלבד, {settings.delivery_fee > 0 ? `${formatILS(settings.delivery_fee)} להזמנה` : "בלי תשלום נוסף"}.</li>
          <li>
            איסוף עצמי: בלי תשלום נוסף, בנקודה שבחרתם בהזמנה, בשעות {settings.pickup_hours}.
          </li>
          <li>בדקו שהכתובת והטלפון נכונים, כדי שנוכל למצוא אתכם.</li>
        </ul>
      </LegalSection>

      <LegalSection id="cancel" icon={CircleX} highlight title={CANCEL_TEXT.title}>
        <p>{CANCEL_TEXT.how}</p>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {cancelLinks(settings).map((l) => {
            const Icon = CANCEL_ICON[l.kind];
            return (
            <a
              key={l.kind}
              href={l.href}
              {...(l.kind === "whatsapp" ? { target: "_blank", rel: "noopener noreferrer" } : {})}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-primary/30 bg-card px-5 !no-underline hover:bg-accent"
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              {l.label}
            </a>
            );
          })}
        </div>
        <ul>
          <li>
            {CANCEL_TEXT.pending} מי שהזמין עם חשבון יכול לבטל לבד ב<Link href="/profile">פרטי החשבון</Link>.
          </li>
          <li>{CANCEL_TEXT.approved}</li>
          <li>{CANCEL_TEXT.problem}</li>
        </ul>
        <p className="text-sm text-muted-foreground">
          שום דבר כאן לא מקטין זכות שיש לכם לפי חוק הגנת הצרכן.
        </p>
      </LegalSection>

      <LegalSection id="more" icon={Info} title="עוד דברים שכדאי לדעת">
        <ul>
          <li>
            מה אנחנו עושים עם הפרטים שלכם: <Link href={PRIVACY_PATH}>פרטיות והודעות</Link>.
          </li>
          <li>
            צריכים עזרה בשימוש באתר? <Link href={ACCESSIBILITY_PATH}>נגישות</Link>.
          </li>
          <li>על ההזמנות באתר חל הדין הישראלי.</li>
        </ul>
      </LegalSection>
    </LegalPage>
  );
}
