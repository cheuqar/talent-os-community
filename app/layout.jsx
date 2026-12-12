import { cookies } from "next/headers";
import { localeCookie, validLanguage } from "../lib/locale.mjs";
import "./style.css";

async function selectedLanguage() {
  return validLanguage((await cookies()).get(localeCookie)?.value);
}
export async function generateMetadata() {
  const english = (await selectedLanguage()) === "en";
  return {
    title: english
      ? "Talent OS · Recruitment workspace"
      : "Talent OS · 招聘工作區",
    description: english
      ? "Manage client openings, interviews, offers, placements and follow-ups in one local workspace."
      : "由客戶接單、面試紀錄及聘書，到到職後跟進的招聘工作區。",
    icons: { icon: "/brand/icon.png", apple: "/brand/apple-touch-icon.png" },
  };
}
export default async function Layout({ children }) {
  const locale = await selectedLanguage();
  return (
    <html lang={locale}>
      <body>{children}</body>
    </html>
  );
}
