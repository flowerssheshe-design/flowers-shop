import type { Metadata } from "next";
import { MessagePage } from "@/components/MessagePage";
import { SHOP_NAME } from "@/lib/shop";

export const metadata: Metadata = { title: `הדף לא נמצא | ${SHOP_NAME}` };

export default function NotFound() {
  return <MessagePage title="הדף לא נמצא">יכול להיות שהקישור ישן או שנפלה טעות בכתובת. הזרים מחכים לכם בחנות.</MessagePage>;
}
