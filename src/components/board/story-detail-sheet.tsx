"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangleIcon, PencilIcon } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import type { StoryDetailResponse } from "@/lib/vault/ui-types";

interface StoryDetailSheetProps {
  project: string;
  storyId: string | null;
  onClose: () => void;
  onEdit: (detail: StoryDetailResponse) => void;
}

export function StoryDetailSheet({
  project,
  storyId,
  onClose,
  onEdit,
}: StoryDetailSheetProps) {
  const [detail, setDetail] = useState<StoryDetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!storyId) {
      return;
    }
    const controller = new AbortController();
    fetch(
      `/api/projects/${encodeURIComponent(project)}/stories/${encodeURIComponent(storyId)}`,
      { signal: controller.signal },
    )
      .then(async (response) => {
        const rawBody = await response.text();
        let body: StoryDetailResponse | { message?: string } = {};
        if (rawBody) {
          try {
            body = JSON.parse(rawBody) as
              | StoryDetailResponse
              | { message?: string };
          } catch {
            body = {};
          }
        }
        if (!response.ok) {
          throw new Error(
            "message" in body && body.message
              ? body.message
              : "No se pudo abrir el detalle.",
          );
        }
        setDetail(body as StoryDetailResponse);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            reason instanceof Error
              ? reason.message
              : "No se pudo abrir el detalle.",
          );
        }
      });
    return () => controller.abort();
  }, [project, storyId]);

  return (
    <Sheet
      open={Boolean(storyId)}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <SheetContent className="overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-2xl">
        <SheetHeader>
          <div className="flex items-start justify-between gap-4 pr-8">
            <div className="flex min-w-0 flex-col gap-1">
              <SheetDescription className="font-mono">
                {storyId ?? "Story"}
              </SheetDescription>
              <SheetTitle>{detail?.story.title ?? "Detalle de story"}</SheetTitle>
            </div>
            {detail ? (
              <Button type="button" variant="outline" onClick={() => onEdit(detail)}>
                <PencilIcon data-icon="inline-start" />
                Editar
              </Button>
            ) : null}
          </div>
        </SheetHeader>

        <div className="flex flex-col gap-5 px-4 pb-8">
          {error ? (
            <Alert variant="destructive">
              <AlertTriangleIcon />
              <AlertTitle>No se pudo cargar el documento</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          {!detail && !error ? <DetailSkeleton /> : null}

          {detail ? (
            <>
              {detail.structuralErrors.length > 0 ||
              detail.diagnostics.length > 0 ? (
                <Alert variant="destructive">
                  <AlertTriangleIcon />
                  <AlertTitle>El documento necesita atención</AlertTitle>
                  <AlertDescription>
                    <ul className="mt-2 flex list-disc flex-col gap-1 pl-4">
                      {[
                        ...detail.structuralErrors,
                        ...detail.diagnostics.map(
                          (diagnostic) => diagnostic.message,
                        ),
                      ].map((message, index) => (
                        <li key={`${message}-${index}`}>{message}</li>
                      ))}
                    </ul>
                  </AlertDescription>
                </Alert>
              ) : null}

              <div className="flex flex-wrap gap-2">
                <Badge>{detail.fields.status}</Badge>
                <Badge variant="outline">{detail.fields.priority}</Badge>
                {detail.fields.size ? (
                  <Badge variant="secondary">{detail.fields.size}</Badge>
                ) : null}
                {detail.fields.uncertainty ? (
                  <Badge variant="secondary">
                    incertidumbre {detail.fields.uncertainty}
                  </Badge>
                ) : null}
              </div>

              <section className="flex flex-col gap-2">
                <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  Relaciones
                </h3>
                {detail.related.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {detail.related.map((related) =>
                      related.broken ? (
                        <Badge key={related.id} variant="destructive">
                          {related.id} · rota
                        </Badge>
                      ) : (
                        <Badge
                          key={`${related.type}-${related.id}`}
                          variant="outline"
                          render={<Link href={related.href} />}
                        >
                          {related.id} · {related.title}
                        </Badge>
                      ),
                    )}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Sin relaciones declaradas.
                  </p>
                )}
              </section>

              <Separator />

              <DocumentSection title="Frontmatter">
                <pre className="overflow-x-auto rounded-lg bg-muted p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">
                  {detail.rawFrontmatter || "Sin frontmatter legible."}
                </pre>
              </DocumentSection>

              <DocumentSection title="Cuerpo Markdown">
                <pre className="font-sans text-sm leading-relaxed whitespace-pre-wrap">
                  {detail.body || "El cuerpo está vacío."}
                </pre>
              </DocumentSection>

              <p className="font-mono text-[11px] text-muted-foreground break-all">
                {detail.story.path} · blob {detail.story.blobSha.slice(0, 12)} ·
                revisión {detail.revision.slice(0, 12)}
              </p>
            </>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function DetailSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-label="Cargando detalle">
      <div className="flex gap-2">
        <Skeleton className="h-5 w-20" />
        <Skeleton className="h-5 w-16" />
      </div>
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-56 w-full" />
    </div>
  );
}

function DocumentSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {title}
      </h3>
      {children}
    </section>
  );
}
