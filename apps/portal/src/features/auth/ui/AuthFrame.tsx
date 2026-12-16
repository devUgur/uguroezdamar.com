import { ThemeToggle } from "@ugur/ui";

/** The public website; the portal's own root would only lead back to the sign-in. */
const SITE_URL = "https://uguroezdamar.com";

/** The quiet frame of the pages a person sees before signing in. */
export function AuthFrame({ title, eyebrow, children }: { title: string; eyebrow: string; children: React.ReactNode }) {
  return (
    <div className="relative flex w-full flex-1 flex-col items-center justify-center overflow-hidden bg-background px-6">
      <div className="absolute top-6 right-8 z-50">
        <ThemeToggle />
      </div>
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-foreground/20 to-transparent opacity-50" />
      <div className="pointer-events-none absolute top-0 left-1/2 h-[600px] w-[600px] -translate-x-1/2 rounded-full bg-primary/5 blur-[120px]" />
      <div className="pointer-events-none absolute right-0 bottom-0 h-[400px] w-[400px] rounded-full bg-primary/5 blur-[100px]" />

      <main className="relative z-10 my-auto w-full max-w-[380px] space-y-8 pb-10">
        <div className="space-y-3 text-center">
          <h1 className="font-serif text-3xl font-medium tracking-tight text-foreground">{title}</h1>
          <p className="flex items-center justify-center gap-3 font-mono text-[13px] text-muted-foreground uppercase opacity-90">
            <span className="h-px w-8 bg-muted-foreground/30" />
            {eyebrow}
            <span className="h-px w-8 bg-muted-foreground/30" />
          </p>
        </div>

        {children}

        <div className="pt-6 text-center">
          <a
            href={SITE_URL}
            className="group inline-flex items-center gap-2 font-mono text-[11px] text-muted-foreground uppercase transition-all duration-300 hover:text-foreground hover:underline"
          >
            <span aria-hidden className="transition-transform duration-300 group-hover:-translate-x-1">&larr;</span>
            Zur Website
          </a>
        </div>
      </main>
    </div>
  );
}
