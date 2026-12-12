import { notFound } from "next/navigation";
import { organizations } from "../../../lib/organizations.mjs";
import Workspace from "../../ui/workspace";
export const dynamic = "force-dynamic";
export default async function Page({ params }) {
  const { profile } = await params;
  const profiles = organizations().map(({ id, name }) => ({ id, name }));
  if (!profiles.some((p) => p.id === profile)) notFound();
  return (
    <div data-talent-organization={profile}>
      <Workspace profiles={profiles} active={profile} />
    </div>
  );
}
