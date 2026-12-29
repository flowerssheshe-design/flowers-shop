import { StaffTheme } from "@/components/staff/StaffTheme";

// Every staff page (login included) uses the staff colors (.staff-theme in globals.css).
export default function StaffLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="staff-theme min-h-screen bg-background text-foreground">
      {/* Before the first paint on a full page load, so the background doesn't flash emerald-cream. */}
      <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('staff-theme')" }} />
      <StaffTheme />
      {children}
    </div>
  );
}
