import Link from "next/link";

import { requireSession } from "@/lib/auth/require-session";
import { getDb } from "@/lib/db/connection";
import {
  getConnectionStatus,
  getDiagnostics,
  getDocuments,
} from "@/lib/db/repository";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DashboardActions } from "@/components/dashboard-actions";
import { Badge } from "@/components/ui/badge";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { ArrowRightIcon, FolderKanbanIcon } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function Home() {
  await requireSession();

  const db = getDb();
  const status = getConnectionStatus(db);

  if (!status) {
    return (
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-6 px-6 py-16">
        <Card>
          <CardHeader>
            <CardTitle>Conecta tu vault</CardTitle>
            <CardDescription>
              Aún no hay ningún repositorio conectado. Configura la conexión a
              GitHub para indexar tu Product OS.
            </CardDescription>
          </CardHeader>
          <div className="flex items-center justify-between gap-2">
            <Button render={<Link href="/setup" />}>Ir al setup</Button>
            <DashboardActions canRefresh={false} />
          </div>
        </Card>
      </main>
    );
  }

  const documents = getDocuments(db);
  const diagnostics = getDiagnostics(db);
  const counts = countByType(documents);
  const lastStatus = status.lastStatus;
  const projects = documents
    .filter((document) => document.type === "project")
    .map((document) => {
      const slug =
        document.project ??
        document.docId ??
        document.path.split("/")[2] ??
        "project";
      return {
        slug,
        title: document.title ?? slug,
        status: document.status ?? "sin estado",
        storyCount: documents.filter(
          (candidate) =>
            candidate.type === "story" && candidate.project === slug,
        ).length,
        path: document.path,
      };
    });

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-7 px-4 py-6 sm:px-6 sm:py-10">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Vault conectado
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">
            {status.owner}/{status.repo}
          </h1>
          <p className="text-sm text-muted-foreground">
            Rama <span className="font-medium text-foreground">{status.branch}</span>
            {status.indexedRevision ? (
              <>
                {" · "}revisión{" "}
                <span className="font-mono text-xs">
                  {status.indexedRevision.slice(0, 10)}
                </span>
              </>
            ) : null}
          </p>
        </div>
        <DashboardActions canRefresh />
      </header>

      {lastStatus?.state === "error" ? (
        <Card className="border-destructive/40">
          <CardHeader>
            <CardTitle className="text-destructive">
              El último refresh falló
            </CardTitle>
            <CardDescription>{lastStatus.message}</CardDescription>
          </CardHeader>
          <p className="text-sm text-muted-foreground">
            Se conserva el último índice confirmado.
          </p>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Documentos" value={documents.length} />
        <StatCard label="Diagnósticos" value={diagnostics.length} />
        <StatCard
          label="Último refresh"
          value={status.lastRefreshAt ? formatDate(status.lastRefreshAt) : "—"}
          mono
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Proyectos</CardTitle>
          <CardDescription>
            Elige un proyecto para abrir su board derivado del Markdown actual.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {projects.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <FolderKanbanIcon />
                </EmptyMedia>
                <EmptyTitle>No hay proyectos indexados</EmptyTitle>
                <EmptyDescription>
                  Refresca el índice después de añadir un project.md al vault.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {projects.map((project) => (
                <Card key={project.slug} className="gap-3 p-4">
                  <CardHeader className="flex-row items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-col gap-1">
                      <CardTitle>{project.title}</CardTitle>
                      <CardDescription className="font-mono text-xs">
                        {project.path}
                      </CardDescription>
                    </div>
                    <Badge variant="outline">{project.status}</Badge>
                  </CardHeader>
                  <CardContent className="flex-row items-center justify-between gap-3">
                    <p className="text-sm text-muted-foreground">
                      {project.storyCount}{" "}
                      {project.storyCount === 1 ? "story" : "stories"}
                    </p>
                    <Button
                      render={
                        <Link
                          href={`/projects/${encodeURIComponent(project.slug)}`}
                        />
                      }
                      nativeButton={false}
                      variant="outline"
                    >
                      Abrir board
                      <ArrowRightIcon data-icon="inline-end" />
                    </Button>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Artefactos indexados</CardTitle>
          <CardDescription>Descubiertos en la revisión actual.</CardDescription>
        </CardHeader>
        <CardContent className="gap-1.5">
          {counts.map(([type, count]) => (
            <div key={type} className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">{type}</span>
              <span className="font-medium tabular-nums">{count}</span>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Diagnósticos</CardTitle>
          <CardDescription>
            Los documentos sanos se indexan aunque otros tengan problemas.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {diagnostics.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin diagnósticos.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {diagnostics.map((d, i) => (
                <li key={`${d.path}-${i}`} className="flex flex-col gap-0.5">
                  <div className="flex items-center gap-2">
                    <span
                      className={
                        d.severity === "error"
                          ? "text-destructive"
                          : "text-muted-foreground"
                      }
                    >
                      {d.severity === "error" ? "●" : "○"}
                    </span>
                    <span className="font-mono text-xs break-all">{d.path}</span>
                  </div>
                  <p className="pl-5 text-sm text-muted-foreground">{d.message}</p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </main>
  );
}

function StatCard({
  label,
  value,
  mono,
}: {
  label: string;
  value: string | number;
  mono?: boolean;
}) {
  return (
    <Card className="gap-1 p-4">
      <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {label}
      </p>
      <p className={mono ? "font-mono text-sm" : "text-2xl font-semibold tabular-nums"}>
        {value}
      </p>
    </Card>
  );
}

function countByType(
  documents: { type: string }[],
): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const doc of documents) {
    counts.set(doc.type, (counts.get(doc.type) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toISOString().replace("T", " ").slice(0, 16);
}
