import type { ArtifactType } from "@/lib/vault/types";

/**
 * Product OS artifacts live under `01 Projects/<project>/`. Classification is
 * driven by the path first (folder conventions) and refined by the frontmatter
 * `type` when present. Files outside the projects tree are ignored.
 */

const PROJECTS_ROOT = "01 Projects/";

export function isVaultCandidate(path: string): boolean {
  return path.startsWith(PROJECTS_ROOT) && path.endsWith(".md");
}

/** The project slug (`01 Projects/<slug>/...`) or null when not applicable. */
export function projectSlug(path: string): string | null {
  if (!path.startsWith(PROJECTS_ROOT)) {
    return null;
  }
  const rest = path.slice(PROJECTS_ROOT.length);
  const slash = rest.indexOf("/");
  if (slash === -1) {
    return null;
  }
  return rest.slice(0, slash);
}

export function classifyByPath(path: string): ArtifactType {
  const base = path.split("/").pop() ?? "";
  if (base === "project.md") {
    return "project";
  }
  if (base === "roadmap.md") {
    return "roadmap";
  }
  if (path.includes("/epics/")) {
    return "epic";
  }
  if (path.includes("/stories/")) {
    return "story";
  }
  if (path.includes("/spikes/")) {
    return "spike";
  }
  if (path.includes("/decisions/")) {
    return "decision";
  }
  if (path.includes("/context/")) {
    return "context";
  }
  return "unknown";
}

const KNOWN_TYPES: ReadonlySet<string> = new Set<ArtifactType>([
  "project",
  "roadmap",
  "epic",
  "story",
  "spike",
  "decision",
  "context",
]);

export function isKnownType(value: unknown): value is ArtifactType {
  return typeof value === "string" && KNOWN_TYPES.has(value);
}
