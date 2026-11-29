import { redirect } from "next/navigation";

/**
 * The separate confirm page was retired (owner, 2026-11-29): suggestions now sit on the
 * page they belong to - each contact, the Tasks page - and Contacts has a "Has
 * suggestions" filter. Old links land on that filter.
 */
export default function ConfirmPage() {
  redirect("/contacts?role=ai");
}
