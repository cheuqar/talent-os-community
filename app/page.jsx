import { redirect } from "next/navigation";
import { organizations } from "../lib/organizations.mjs";
import Workspace from "./ui/workspace";
export const dynamic = "force-dynamic";
export default function Page() {
  const first = organizations()[0];
  if (first) redirect("/org/" + first.id);
  return <Workspace />;
}
