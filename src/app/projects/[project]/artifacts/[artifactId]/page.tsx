import Link from "next/link";
import { AlertTriangleIcon, ArrowLeftIcon } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { requireSession } from "@/lib/auth/require-session";
import { parseFrontmatter } from "@/lib/vault/frontmatter";
import {
  findArtifactDocument,
  getConnectedVault,
} from "@/lib/vault/server";

export const dynamic = "force-dynamic";

export default async function Page({
  params,
}: {
  params: Promise<{ project: string; artifactId: string }>;
}) {
  await requireSession();
  const { project, artifactId } = await params;
  const vault = getConnectedVault();
  const document = vault
    ? findArtifactDocument(vault.documents, project, artifactId)
    : undefined;

  if (!vault?.connection.indexedRevision || !document) {
    return (
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-5 px-5 py-12">
        <h1 className="text-xl font-semibold">Artefacto no encontrado</h1>
        <Button
          render={<Link href={`/projects/${encodeURIComponent(project)}`} />}
          nativeButton={false}
        >
          <ArrowLeftIcon data-icon="inline-start" />
          Volver al board
        </Button>
      </main>
    );
  }

  let content = "";
  let loadError: string | null = null;
  try {
    content = await vault.client.getBlob(
      vault.connection.owner,
      vault.connection.repo,
      document.blobSha,
    );
  } catch {
    loadError = "No se pudo leer el blob confirmado desde GitHub.";
  }
  const parsed = parseFrontmatter(content);
  const diagnostics = vault.diagnostics.filter(
    (diagnostic) => diagnostic.path === document.path,
  );

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-5 px-4 py-6 sm:px-6">
      <header className="flex items-start gap-3">
        <Button
          render={<Link href={`/projects/${encodeURIComponent(project)}`} />}
          nativeButton={false}
          variant="ghost"
          size="icon"
          aria-label="Volver al board"
        >
          <ArrowLeftIcon />
        </Button>
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <Badge>{document.type}</Badge>
            {document.status ? (
              <Badge variant="outline">{document.status}</Badge>
            ) : null}
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {document.title ?? artifactId}
          </h1>
          <p className="font-mono text-xs text-muted-foreground break-all">
            {document.path}
          </p>
        </div>
      </header>

      {loadError || parsed.errors.length > 0 || diagnostics.length > 0 ? (
        <Alert variant="destructive">
          <AlertTriangleIcon />
          <AlertTitle>El documento necesita atención</AlertTitle>
          <AlertDescription>
            <ul className="mt-2 flex list-disc flex-col gap-1 pl-4">
              {loadError ? <li>{loadError}</li> : null}
              {parsed.errors.map((error) => (
                <li key={`${error.line}-${error.message}`}>
                  {error.message} (línea {error.line})
                </li>
              ))}
              {diagnostics.map((diagnostic, index) => (
                <li key={`${diagnostic.code}-${index}`}>{diagnostic.message}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Frontmatter</CardTitle>
        </CardHeader>
        <CardContent>
          <pre className="overflow-x-auto rounded-lg bg-muted p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">
            {frontmatterSlice(content)}
          </pre>
        </CardContent>
        <Separator />
        <CardHeader>
          <CardTitle>Cuerpo Markdown</CardTitle>
        </CardHeader>
        <CardContent>
          <pre className="font-sans text-sm leading-relaxed whitespace-pre-wrap">
            {parsed.body || "El cuerpo está vacío."}
          </pre>
        </CardContent>
      </Card>
    </main>
  );
}

function frontmatterSlice(content: string): string {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const close = lines.findIndex(
    (line, index) => index > 0 && line.trim() === "---",
  );
  return close === -1 ? "" : lines.slice(0, close + 1).join("\n");
}
