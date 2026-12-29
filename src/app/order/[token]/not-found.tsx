import { MessagePage } from "@/components/MessagePage";

export default function OrderNotFound() {
  return (
    <MessagePage title="לא מצאנו את ההזמנה">
      יכול להיות שהקישור לא הועתק עד הסוף, או שעברו יותר מ-90 יום מההזמנה. אפשר לכתוב לנו בוואטסאפ ונבדוק.
    </MessagePage>
  );
}
