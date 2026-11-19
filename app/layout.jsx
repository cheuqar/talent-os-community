import "./style.css";
export const metadata = {
  title: "Talent OS · 招聘工作區",
  description: "客戶、招聘批次與職位管理",
};
export default function Layout({ children }) {
  return (
    <html lang="zh-HK">
      <body>{children}</body>
    </html>
  );
}
