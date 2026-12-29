import { redirect } from "next/navigation";

/** The old task list. "/staff" sends everyone to their own first screen, so old links and notifications still work. */
export default function Page() {
  redirect("/staff");
}
