/**
 * What Ugur pastes to install a skill (ADR 0068, O7a), read without any network call: a skills.sh page, a GitHub URL or
 * a copied `npx skills add …` command. The result names a public GitHub repository and, as far as the input says, the
 * branch, the directory and the skill's name. Which commit that is, import.ts asks GitHub.
 *
 *   https://skills.sh/<owner>/<repo>[/<skill>]
 *   https://github.com/<owner>/<repo>[/tree|blob/<ref>/<path>]
 *   npx skills add <owner>/<repo>[@<skill>] [--skill <skill>]     (also pnpm dlx, bunx, with a GitHub URL as source)
 *   <owner>/<repo>[@<skill>]
 *
 * A branch with a slash in its name cannot be told from a directory in a tree URL; the first segment is the branch.
 */
export interface SkillRef {
  owner: string;
  repo: string;
  /** Branch, tag or commit from a tree or blob URL; null means the repository's default branch. */
  ref: string | null;
  /** Directory in the repository that holds the SKILL.md; null means it is found by name or is the only one. */
  path: string | null;
  /** The skill's name as the input gives it (skills.sh, `--skill`, `@skill`). */
  skill: string | null;
}

export class SkillInputError extends Error {}

const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO = /^[A-Za-z0-9._-]{1,100}$/;
const SKILL = /^[A-Za-z0-9._-]{1,64}$/;
const INSTALLERS = /^(?:npx|bunx|pnpx|pnpm\s+dlx|yarn\s+dlx)\s+(?:-y\s+|--yes\s+)?skills(?:@[\w.-]+)?\s+(?:add|install|i)\s+/i;

function repoOf(owner: string | undefined, repo: string | undefined): { owner: string; repo: string } {
  const name = (repo ?? "").replace(/\.git$/i, "");
  if (!owner || !OWNER.test(owner) || !REPO.test(name) || name === "." || name === "..") throw new SkillInputError("Darin steht kein GitHub-Repository der Form owner/repo.");
  return { owner, repo: name };
}

function skillName(value: string | undefined | null): string | null {
  if (!value) return null;
  if (!SKILL.test(value)) throw new SkillInputError(`„${value.slice(0, 80)}“ ist kein gültiger Skill-Name.`);
  return value;
}

function cleanPath(segments: string[]): string | null {
  const parts = segments.filter(Boolean);
  if (parts.some((part) => part === "." || part === "..")) throw new SkillInputError("Der Pfad darf nicht nach oben zeigen.");
  if (parts.at(-1)?.toLowerCase() === "skill.md") parts.pop();
  return parts.length ? parts.join("/") : null;
}

function fromUrl(url: URL): SkillRef {
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const segments = url.pathname.split("/").filter(Boolean).map((part) => decodeURIComponent(part));
  if (host === "skills.sh") {
    const { owner, repo } = repoOf(segments[0], segments[1]);
    return { owner, repo, ref: null, path: null, skill: skillName(segments[2]) };
  }
  if (host === "github.com") {
    const { owner, repo } = repoOf(segments[0], segments[1]);
    const kind = segments[2];
    if (!kind) return { owner, repo, ref: null, path: null, skill: null };
    if ((kind === "tree" || kind === "blob") && segments[3]) return { owner, repo, ref: segments[3], path: cleanPath(segments.slice(4)), skill: null };
    throw new SkillInputError("Diese GitHub-Adresse zeigt weder auf ein Repository noch auf einen Ordner darin.");
  }
  throw new SkillInputError("Erlaubt sind Adressen von skills.sh und github.com.");
}

function fromSource(source: string, skill: string | null): SkillRef {
  if (/^https?:\/\//i.test(source)) {
    const ref = fromUrl(new URL(source));
    return { ...ref, skill: skill ?? ref.skill };
  }
  const [place, named] = source.split("@") as [string, string | undefined];
  const [owner, repo, ...rest] = place.split("/");
  if (rest.length) throw new SkillInputError("Erwartet wird owner/repo, ohne weiteren Pfad.");
  return { ...repoOf(owner, repo), ref: null, path: null, skill: skillName(skill ?? named ?? null) };
}

/** Reads a pasted skill URL or install command; throws SkillInputError with a sentence for the office. */
export function resolveSkillInput(input: string): SkillRef {
  const text = input.trim().replace(/^\$\s*/, "");
  if (!text) throw new SkillInputError("Bitte eine Adresse oder einen Befehl einfügen.");
  if (text.length > 500) throw new SkillInputError("Die Eingabe ist zu lang.");

  const installer = text.match(INSTALLERS);
  if (installer) {
    const words = text.slice(installer[0].length).split(/\s+/).filter(Boolean);
    let source: string | null = null;
    let skill: string | null = null;
    for (let index = 0; index < words.length; index += 1) {
      const word = words[index] ?? "";
      if (word === "--skill" || word === "-s") {
        skill = skillName(words[index + 1]);
        index += 1;
      } else if (word.startsWith("--skill=")) {
        skill = skillName(word.slice("--skill=".length));
      } else if (word === "-a" || word === "--agent") {
        index += 1;
      } else if (!word.startsWith("-") && !source) {
        source = word;
      }
    }
    if (!source) throw new SkillInputError("Im Befehl fehlt die Quelle (owner/repo).");
    return fromSource(source, skill);
  }
  if (/^https?:\/\//i.test(text)) {
    let url: URL;
    try {
      url = new URL(text);
    } catch {
      throw new SkillInputError("Die Adresse ist nicht lesbar.");
    }
    return fromUrl(url);
  }
  if (/^(skills\.sh|github\.com)\//i.test(text)) return fromUrl(new URL(`https://${text}`));
  return fromSource(text, null);
}
