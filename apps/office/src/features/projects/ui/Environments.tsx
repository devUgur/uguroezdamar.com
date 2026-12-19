import { listBox, Nothing, Notice, textLink } from "@/src/ui/parts";
import type { ProjectEnvironments, ProjectPreviews } from "../types";
import { EnvironmentCell } from "./EnvironmentCell";

interface EnvironmentsProps {
  data: ProjectEnvironments | null;
  /** Previews the workstation uploaded before the pipeline (ADR 0036); they go with E8. */
  previews: ProjectPreviews;
}

const TARGET: Record<string, string> = { "cloudflare-workers": "Cloudflare Workers", "cloudflare-pages": "Cloudflare Pages", vercel: "Vercel", expo: "Expo", "github-release": "GitHub Release", npm: "npm", container: "Container" };

function ManifestLine({ manifest, repo }: { manifest: ProjectEnvironments["manifest"]; repo: string | null }) {
  const file = repo ? (
    <a href={`https://github.com/${repo}/blob/${manifest.ref ?? "HEAD"}/${manifest.path}`} target="_blank" rel="noreferrer" className={textLink}>
      {manifest.path}
    </a>
  ) : (
    manifest.path
  );
  if (manifest.state === "invalid") return <Notice tone="error">{file} ist fehlerhaft, es gelten die Apps der letzten gültigen Fassung: {manifest.error}</Notice>;
  return (
    <p className="text-xs text-muted-foreground">
      {manifest.state === "present" ? <>Gewollt laut {file}, geschehen laut GitHub-Deployments.</> : <>Ohne {file}: Die Apps kommen aus den Namen der GitHub-Umgebungen.</>}
    </p>
  );
}

/** The project's apps with production, dev and the open previews; each cell a link to the running app (ADR 0063, E2). */
export function Environments({ data, previews }: EnvironmentsProps) {
  if (!data) return <Notice tone="error">Die Umgebungen sind gerade nicht abrufbar.</Notice>;
  const uploaded = previews.previews.filter((preview) => preview.status === "ready");
  return (
    <div className="flex flex-col gap-3">
      <ManifestLine manifest={data.manifest} repo={data.repo} />
      {data.apps.length ? (
        <div className="overflow-x-auto rounded-lg border border-border/60 bg-card/60">
          <table className="w-full min-w-xl text-left text-sm">
            <thead className="border-b border-border/60 text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">App</th>
                <th scope="col" className="px-4 py-2 font-medium">Produktion</th>
                <th scope="col" className="px-4 py-2 font-medium">Dev</th>
                <th scope="col" className="px-4 py-2 font-medium">Vorschauen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60 align-top">
              {data.apps.map((app) => {
                const open = app.environments.filter((slot) => slot.stage === "preview");
                return (
                  <tr key={app.id}>
                    <th scope="row" className="px-4 py-3 font-normal">
                      <span className="block font-mono text-sm">{app.id}</span>
                      <span className="block text-xs text-muted-foreground">{[app.kind, app.target ? (TARGET[app.target] ?? app.target) : null].filter(Boolean).join(" · ") || "beobachtet"}</span>
                    </th>
                    <td className="max-w-56 px-4 py-3">
                      <EnvironmentCell slot={app.environments.find((slot) => slot.stage === "production")} />
                    </td>
                    <td className="max-w-56 px-4 py-3">
                      <EnvironmentCell slot={app.environments.find((slot) => slot.stage === "dev")} />
                    </td>
                    <td className="max-w-56 px-4 py-3">
                      {open.length ? (
                        <ul className="flex flex-col gap-2">
                          {open.map((slot) => (
                            <li key={slot.slot}>
                              <EnvironmentCell slot={slot} label={slot.pull ? `#${slot.pull.number} ${slot.pull.title ?? ""}`.trim() : slot.slot} />
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <span className="text-sm text-muted-foreground">–</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <Nothing>Noch keine Umgebung. Sobald GitHub ein Deployment meldet oder {data.manifest.path} Apps nennt, stehen sie hier.</Nothing>
      )}
      {uploaded.length ? (
        <ul className={listBox} aria-label="Previews der Workstation">
          {uploaded.map((preview) => (
            <li key={preview.alias} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2.5 text-sm">
              <span>{preview.ref} · Workstation</span>
              <a href={preview.url} target="_blank" rel="noreferrer" className="font-mono text-xs break-all underline-offset-4 hover:underline">
                {preview.url}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
