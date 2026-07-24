import Link from "next/link";
import { ArrowLeftIcon } from "lucide-react";

import { StoryBoard } from "@/components/board/story-board";
import { DashboardActions } from "@/components/dashboard-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requireSession } from "@/lib/auth/require-session";
import { getDb } from "@/lib/db/connection";
import {
  getConnectionStatus,
  getDiagnostics,
  getDocuments,
} from "@/lib/db/repository";
import type { ProjectSummary } from "@/lib/vault/ui-types";
import { toStorySummary } from "@/lib/vault/view";

interface ProjectBoardPageProps {
  projectSlug: string;
  selectedStoryId?: string;
}

export async function ProjectBoardPage({
  projectSlug,
  selectedStoryId,
}: ProjectBoardPageProps) {
  await requireSession();
  const db = getDb();
  const connection = getConnectionStatus(db);
  const documents = getDocuments(db);
  const diagnostics = getDiagnostics(db);
  const projectDocument = documents.find(
    (document) =>
      document.type === "project" &&
      (document.project === projectSlug ||
        document.docId === projectSlug ||
        document.path.startsWith(`01 Projects/${projectSlug}/`)),
  );

  if (!connection?.indexedRevision || !projectDocument) {
    return (
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-5 px-5 py-12">
        <h1 className="text-xl font-semibold">Proyecto no disponible</h1>
        <p className="text-sm text-muted-foreground">
          El proyecto no existe en el último índice confirmado.
        </p>
        <Button render={<Link href="/" />} nativeButton={false}>
          <ArrowLeftIcon data-icon="inline-start" />
          Volver a proyectos
        </Button>
      </main>
    );
  }

  const stories = documents
    .filter(
      (document) =>
        document.type === "story" && document.project === projectSlug,
    )
    .map((document) => toStorySummary(document, diagnostics));
  const epicOptions = documents
    .filter(
      (document) =>
        document.type === "epic" &&
        document.project === projectSlug &&
        document.docId,
    )
    .map((document) => ({
      id: document.docId!,
      title: document.title ?? document.docId!,
    }));
  const project: ProjectSummary = {
    slug: projectSlug,
    id: projectDocument.docId ?? projectSlug,
    title: projectDocument.title ?? projectSlug,
    status: projectDocument.status ?? "sin estado",
    storyCount: stories.length,
    path: projectDocument.path,
  };

  return (
    <main className="flex w-full flex-1 flex-col gap-6 px-4 py-5 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <Button
            render={<Link href="/" />}
            nativeButton={false}
            variant="ghost"
            size="icon"
            aria-label="Volver a proyectos"
          >
            <ArrowLeftIcon />
          </Button>
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-2xl font-semibold tracking-tight">
                {project.title}
              </h1>
              <Badge variant="outline">{project.status}</Badge>
            </div>
            <p className="font-mono text-xs text-muted-foreground">
              {connection.owner}/{connection.repo} · {connection.branch} ·{" "}
              {connection.indexedRevision.slice(0, 10)}
            </p>
          </div>
        </div>
        <DashboardActions canRefresh />
      </header>

      <StoryBoard
        key={connection.indexedRevision}
        project={project}
        initialStories={stories}
        initialRevision={connection.indexedRevision}
        selectedStoryId={selectedStoryId}
        epicOptions={epicOptions}
      />
    </main>
  );
}
