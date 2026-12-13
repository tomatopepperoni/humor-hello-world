import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/profile";

/** /week is "my week": your own line, or sign in first. */
export default async function MyWeek() {
  const { user } = await getCurrentProfile();
  redirect(user ? `/week/${user.id}` : "/login?next=%2Fweek");
}
