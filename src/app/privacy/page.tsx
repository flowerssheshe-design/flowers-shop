import type { Metadata } from "next";
import Link from "next/link";
import { BellRing, Cookie, Database, EyeOff, Gift, Link2, MessageCircle, ShieldCheck, UserCheck, Users } from "lucide-react";
import { LegalPage, LegalSection, SellerTable } from "@/components/legal/LegalPage";
import { NotificationToggle } from "@/components/staff/marketing/PushPrompt";
import { getSessionUser } from "@/lib/auth";
import { getServerSettings } from "@/lib/settings-server";
import { PRIVACY_PATH, SHOP_NAME, sellerDetails } from "@/lib/shop";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `פרטיות והודעות | ${SHOP_NAME}`,
  description: "אילו פרטים אנחנו שומרים, למה, מי רואה אותם ואיך מפסיקים לקבל הודעות.",
};

export default async function PrivacyPage() {
  const [settings, user] = await Promise.all([getServerSettings(), getSessionUser()]);

  return (
    <LegalPage
      path={PRIVACY_PATH}
      title="פרטיות והודעות"
      intro="אילו פרטים אנחנו שומרים, למה, ואיך מפסיקים לקבל הודעות."
      user={user}
      facts={[
        { icon: ShieldCheck, title: "לא מוכרים פרטים", text: "לאף אחד. כאן כתוב מי כן רואה אותם", href: "#who" },
        { icon: BellRing, title: "פרסומות רק מבחירה", text: "ואפשר להפסיק בכל רגע, בחינם", href: "#messages" },
        { icon: UserCheck, title: "המידע שלכם", text: "אפשר לבקש לראות, לתקן ולמחוק", href: "#rights" },
        { icon: EyeOff, title: "בלי מעקב פרסומי", text: "של חברות אחרות באתר", href: "#cookies" },
      ]}
    >
      <LegalSection id="what" icon={Database} title="מה אנחנו שומרים ולמה">
        <ul>
          <li>
            <strong>בהזמנה:</strong> שם, טלפון, מה הזמנתם, אופן התשלום, הערות וברכה, ובמשלוח גם כתובת. צריך אותם כדי להכין את
            הזר, למסור אותו ולדבר איתכם אם משהו משתנה.
          </li>
          <li>
            <strong>בבקשה לזר שאזל:</strong> שם וטלפון, כדי לחזור אליכם.
          </li>
          <li>
            <strong>בחשבון:</strong> שם, אימייל, סיסמה מוצפנת, ואם מילאתם גם טלפון וכתובת. זה בשביל להתחבר, לראות הזמנות ולקבל
            הנחת לקוח קבוע.
          </li>
          <li>
            <strong>בוואטסאפ:</strong> הודעות ששולחים לנו, כדי לענות.
          </li>
          <li>
            <strong>בהרשמה לעבודה אצלנו:</strong> שם, טלפון, העבודות שבחרתם וקוד כניסה מוצפן, כדי לחזור אליכם ולסדר עבודה.
          </li>
          <li>
            <strong>בביקור באתר:</strong> מספר אקראי לביקור, הדף הראשון שנכנסתם אליו ומאיזה אתר הגעתם, כדי לדעת כמה אנשים
            מבקרים. לביקור לא מצורפים שם או טלפון.
          </li>
        </ul>
        <p>
          אתם לא חייבים לפי חוק למסור פרטים. בלי שם וטלפון (ובמשלוח גם כתובת) לא נוכל לטפל בהזמנה.
        </p>
      </LegalSection>

      <LegalSection id="recipient" icon={Gift} title="פרחים למישהו אחר">
        <p>
          אם כתבתם פרטים של מי שמקבל את הזר, נשתמש בהם רק כדי למסור אותו, ולא נשלח לו פרסומות. אל תכתבו בברכה או בהערות דברים
          פרטיים שלא צריך בשביל המשלוח.
        </p>
      </LegalSection>

      <LegalSection id="order-page" icon={Link2} title="הדף של ההזמנה">
        <p>
          לכל הזמנה באתר יש קישור אישי. מי שמחזיק בקישור רואה את ההזמנה, אז שתפו אותו רק עם מי שאתם סומכים עליו. הדף לא מופיע
          במנועי חיפוש, והקישור מפסיק לעבוד 90 יום אחרי ההזמנה.
        </p>
      </LegalSection>

      <LegalSection id="who" icon={Users} title="מי עוד רואה את הפרטים">
        <ul>
          <li>
            אנשי הצוות שלנו שמטפלים בהזמנות, בדוכנים ובמשלוחים, לפי מה שהם צריכים לעבודה. מנהלים מקבלים לטלפון התראה על הזמנה
            חדשה, עם השם והזרים שהוזמנו.
          </li>
          <li>חברות שמפעילות בשבילנו את האתר: Supabase (שמירת הנתונים והחשבונות) ו-Netlify (הפעלת האתר).</li>
          <li>וואטסאפ (Meta), כשאנחנו מתכתבים שם.</li>
          <li>חברת הדפדפן שלכם (למשל Google או Apple), אם הפעלתם התראות. דרכן עוברות גם ההתראות לצוות.</li>
          <li>ביט, כשמשלמים שם. התשלום עצמו נעשה באפליקציה שלהם ולפי התנאים שלהם.</li>
          <li>רשויות, אם החוק מחייב אותנו.</li>
        </ul>
        <p>אנחנו לא מוכרים פרטים לאף אחד. חלק מהחברות האלה שומרות מידע גם מחוץ לישראל.</p>
      </LegalSection>

      <LegalSection id="messages" icon={BellRing} highlight title="הודעות ופרסומות">
        <p>
          הודעות על ההזמנה עצמה נשלחות כי הזמנתם. פרסומות (תזכורת להזמין, זרים חדשים, מבצעים) הן רק מבחירה, ואפשר להפסיק בכל
          רגע, בחינם:
        </p>
        <ul>
          <li>בוואטסאפ: עונים &quot;הסר&quot; על ההודעה.</li>
          <li>
            יש לכם חשבון? מכבים ב<Link href="/profile">פרטי החשבון</Link>. זה מכבה גם את ההתראות במכשירים שמחוברים לחשבון.
          </li>
          <li>התראות במכשיר הזה: מכבים כאן.</li>
          <li>אפשר גם לכתוב או להתקשר אלינו, בפרטים שבסוף הדף.</li>
        </ul>
        <div className="rounded-xl border border-primary/15 bg-card p-3">
          <NotificationToggle />
        </div>
      </LegalSection>

      <LegalSection id="cookies" icon={Cookie} title="קובצי Cookie ושמירה בדפדפן">
        <ul>
          <li>Cookie של התחברות, כדי שתישארו מחוברים.</li>
          <li>
            אם הגעתם מקישור פרסומי שלנו, Cookie אחד ל-30 יום שזוכר איזה קישור זה היה. אם תזמינו או תירשמו, יירשם גם מאיזה קישור
            הגעתם, כדי לדעת איזה פרסום עזר.
          </li>
          <li>בדפדפן עצמו נשמרים הסל שהתחלתם, מספר הביקור, הבחירה שלכם לגבי התראות, והאם כבר שלחתם לנו אישור תשלום.</li>
        </ul>
        <p>אין באתר מעקב פרסומי של חברות אחרות.</p>
      </LegalSection>

      <LegalSection id="rights" icon={UserCheck} title="הזכויות שלכם">
        <ul>
          <li>אפשר לבקש לראות את המידע שיש לנו עליכם ולתקן אותו. שם, טלפון וכתובת אפשר לתקן לבד בפרטי החשבון.</li>
          <li>אפשר לבקש שנמחק את הפרטים. נמחק את מה שהחוק לא מחייב אותנו לשמור, למשל רישום של מכירות.</li>
          <li>כרגע פרטים לא נמחקים לבד אחרי זמן מסוים, אז אם תרצו שנמחק, כתבו לנו.</li>
          <li>
            לא קיבלתם מענה? אפשר לפנות ל<a href="https://www.gov.il/he/departments/the_privacy_protection_authority">רשות להגנת הפרטיות</a>.
          </li>
        </ul>
      </LegalSection>

      <LegalSection id="contact-privacy" icon={MessageCircle} title="מי אחראי על המידע">
        <SellerTable details={sellerDetails(settings)} />
      </LegalSection>
    </LegalPage>
  );
}
