import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { localeCookie, translate, validLanguage } from "../lib/locale.mjs";
import { organizations } from "../lib/organizations.mjs";
import LanguagePicker from "./ui/language";
import Workspace from "./ui/workspace";
export const dynamic = "force-dynamic";
export default async function Page() {
  const profiles = organizations();
  if (!profiles.length) return <Workspace />;
  if (profiles.length === 1) redirect("/org/" + profiles[0].id);

  const locale = validLanguage((await cookies()).get(localeCookie)?.value);
  return (
    <main className="sign organization-chooser">
      <div className="brand">
        <img src="/brand/talent-os.png" width="42" height="42" alt="" />
        <span>Talent OS</span>
      </div>
      <h1 id="organizations">{translate(locale, "選擇機構")}</h1>
      <nav aria-labelledby="organizations">
        {profiles.map(({ id, name }) => (
          <a href={"/org/" + id} key={id}>
            {name}
            <span aria-hidden="true">→</span>
          </a>
        ))}
      </nav>
      <LanguagePicker locale={locale} />
    </main>
  );
}
