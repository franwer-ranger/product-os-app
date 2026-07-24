import type {
  ReadinessCheck,
  StoryDraft,
  StoryFields,
  WorkflowStatus,
} from "@/lib/vault/story";
import type { Diagnostic } from "@/lib/vault/types";

export interface ProjectSummary {
  slug: string;
  id: string;
  title: string;
  status: string;
  storyCount: number;
  path: string;
}

export interface StorySummary {
  id: string;
  title: string;
  status: WorkflowStatus;
  priority: string;
  epic: string;
  dependsOn: string[];
  blocks: string[];
  labels: string[];
  path: string;
  blobSha: string;
  diagnostics: Diagnostic[];
}

export interface RelatedArtifact {
  id: string;
  title: string;
  type: string;
  href: string;
  broken: boolean;
}

export interface StoryDetailResponse {
  story: StorySummary;
  fields: StoryFields;
  body: string;
  rawFrontmatter: string;
  raw: string;
  revision: string;
  structuralErrors: string[];
  diagnostics: Diagnostic[];
  related: RelatedArtifact[];
  readiness: ReadinessCheck[];
}

export interface StoryTemplateResponse {
  revision: string;
  fields: StoryFields;
  body: string;
  templatePath: string;
  pathConvention: string;
}

export interface WriteSuccessResponse {
  ok: true;
  commitSha: string;
  blobSha: string;
  revision: string;
  path: string;
}

export interface ConflictVersion {
  revision: string;
  blobSha: string | null;
  content: string | null;
}

export interface WriteConflictResponse {
  ok: false;
  code: "conflict";
  message: string;
  local: ConflictVersion;
  remote: ConflictVersion;
}

export interface WriteErrorResponse {
  ok: false;
  code: string;
  message: string;
  issues?: Array<{ field: string; message: string }>;
  readiness?: ReadinessCheck[];
}

export type WriteResponse =
  | WriteSuccessResponse
  | WriteConflictResponse
  | WriteErrorResponse;

export interface StoryWriteRequest {
  expectedRevision: string;
  expectedBlobSha: string;
  expectedPath: string;
  mode: "status" | "edit";
  status?: WorkflowStatus;
  draft?: StoryDraft;
}

export interface StoryCreateRequest {
  expectedRevision: string;
  draft: StoryDraft;
}
