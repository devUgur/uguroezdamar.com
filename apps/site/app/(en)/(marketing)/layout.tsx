import { ScrollProgress } from "@ugur/ui";
import { MotionProvider } from "@/src/components/public/motion/MotionProvider";
import { SiteHeader, SiteFooter, CursorHalo } from "@/src/features/navigation";

export default function MarketingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <MotionProvider>
      <div className="flex min-h-dvh flex-col bg-background text-foreground transition-colors">
        <ScrollProgress />
        <CursorHalo />
        <SiteHeader />
        <main id="main-content" className="flex-1 pt-20">
          {children}
        </main>
        <SiteFooter />
      </div>
    </MotionProvider>
  );
}
