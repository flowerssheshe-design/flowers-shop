import type { Metadata } from "next";
import { Check, CircleAlert, HandHelping, MessageCircle } from "lucide-react";
import { LegalPage, LegalSection, SellerTable } from "@/components/legal/LegalPage";
import { getSessionUser } from "@/lib/auth";
import { getServerSettings } from "@/lib/settings-server";
import { ACCESSIBILITY_PATH, SHOP_NAME, sellerDetails } from "@/lib/shop";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `נגישות | ${SHOP_NAME}`,
  description: "מה עשינו כדי שהאתר יהיה נוח לכולם, מה עוד חסר, ואיך מקבלים עזרה בהזמנה.",
};

export default async function AccessibilityPage() {
  const [settings, user] = await Promise.all([getServerSettings(), getSessionUser()]);

  return (
    <LegalPage path={ACCESSIBILITY_PATH} title="נגישות" intro="חשוב לנו שכל אחד יוכל להזמין זר לשבת." user={user}>
      <LegalSection id="help" icon={HandHelping} highlight title="קשה להזמין באתר? נעזור">
        <p>דברו איתנו ונעשה את ההזמנה יחד, בטלפון או בהודעה. גם אם צריך עזרה באיסוף מהדוכן, ספרו לנו מראש.</p>
        <SellerTable details={sellerDetails(settings).filter((d) => d.href)} />
      </LegalSection>

      <LegalSection id="done" icon={Check} title="מה עשינו באתר">
        <ul>
          <li>אפשר להגדיל את הדף בטלפון ובמחשב.</li>
          <li>אפשר לעבור בין הכפתורים והשדות עם המקלדת, ויש קישור לדילוג ישר לתוכן.</li>
          <li>לכפתורים, לשדות ולבחירות בהזמנה יש שמות שקורא מסך יכול להקריא, והודעות שגיאה מוקראות.</li>
          <li>מי שביקש במכשיר פחות תנועה, יראה פחות אנימציות.</li>
        </ul>
      </LegalSection>

      <LegalSection id="missing" icon={CircleAlert} title="מה עוד לא מושלם">
        <ul>
          <li>לתמונות של הזרים יש שם, אבל עוד אין תיאור מלא של מה רואים בהן.</li>
          <li>עוד לא בדקנו את כל האתר עם קורא מסך, והוא לא עבר בדיקה של מומחה נגישות.</li>
          <li>ביט ווואטסאפ הם אתרים ואפליקציות של חברות אחרות, ואין לנו שליטה על הנגישות שלהם.</li>
        </ul>
      </LegalSection>

      <LegalSection id="report" icon={MessageCircle} title="מצאתם בעיה?">
        <p>כתבו לנו באיזה דף זה קרה, מה ניסיתם לעשות ובאיזה מכשיר. נבדוק ונחזור אליכם.</p>
      </LegalSection>
    </LegalPage>
  );
}
