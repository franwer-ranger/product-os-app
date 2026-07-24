"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCorners,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
  type KeyboardCoordinateGetter,
} from "@dnd-kit/core";
import {
  AlertCircleIcon,
  CheckCircle2Icon,
  CircleIcon,
  Columns3Icon,
  GripVerticalIcon,
  PlusIcon,
} from "lucide-react";

import { StoryDetailSheet } from "@/components/board/story-detail-sheet";
import { StoryEditorDialog } from "@/components/board/story-editor-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import {
  WORKFLOW_STATUSES,
  type StoryDraft,
  type WorkflowStatus,
} from "@/lib/vault/story";
import type {
  ProjectSummary,
  StoryDetailResponse,
  StorySummary,
  StoryTemplateResponse,
  WriteConflictResponse,
  WriteResponse,
  WriteSuccessResponse,
} from "@/lib/vault/ui-types";

const STATUS_LABELS: Record<WorkflowStatus, string> = {
  inbox: "Inbox",
  backlog: "Backlog",
  refining: "Refining",
  ready: "Ready",
  "in-progress": "In progress",
  review: "Review",
  done: "Done",
  cancelled: "Cancelled",
};

const STATUS_ITEMS = WORKFLOW_STATUSES.map((status) => ({
  value: status,
  label: STATUS_LABELS[status],
}));

type BoardColumnId =
  | "inbox"
  | "refining-backlog"
  | "ready-in-progress"
  | "review"
  | "done"
  | "cancelled";

interface BoardColumnDefinition {
  id: BoardColumnId;
  label: string;
  description: string;
  statuses: WorkflowStatus[];
}

const BOARD_COLUMNS: BoardColumnDefinition[] = [
  {
    id: "inbox",
    label: "Inbox",
    description: "Stories recién capturadas",
    statuses: ["inbox"],
  },
  {
    id: "refining-backlog",
    label: "Refining / Backlog",
    description: "Refining arriba, Backlog debajo",
    statuses: ["refining", "backlog"],
  },
  {
    id: "ready-in-progress",
    label: "Ready / In progress",
    description: "Ready arriba, In progress debajo",
    statuses: ["ready", "in-progress"],
  },
  {
    id: "review",
    label: "Review",
    description: "Stories pendientes de revisión",
    statuses: ["review"],
  },
  {
    id: "done",
    label: "Done",
    description: "Stories completadas",
    statuses: ["done"],
  },
  {
    id: "cancelled",
    label: "Cancelled",
    description: "Stories canceladas",
    statuses: ["cancelled"],
  },
];

const DEFAULT_VISIBLE_COLUMNS = new Set<BoardColumnId>([
  "refining-backlog",
  "ready-in-progress",
  "review",
  "done",
]);

const BOARD_STATUS_ORDER = BOARD_COLUMNS.flatMap(
  (column) => column.statuses,
);

interface StoryBoardProps {
  project: ProjectSummary;
  initialStories: StorySummary[];
  initialRevision: string;
  selectedStoryId?: string;
  epicOptions: Array<{ id: string; title: string }>;
}

export function StoryBoard({
  project,
  initialStories,
  initialRevision,
  selectedStoryId,
  epicOptions,
}: StoryBoardProps) {
  const router = useRouter();
  const [stories, setStories] = useState(initialStories);
  const [revision, setRevision] = useState(initialRevision);
  const [visibleColumns, setVisibleColumns] = useState(
    () => new Set(DEFAULT_VISIBLE_COLUMNS),
  );
  const [activeId, setActiveId] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);
  const [conflict, setConflict] = useState<WriteConflictResponse | null>(null);
  const [editor, setEditor] = useState<{
    mode: "create" | "edit";
    source: StoryTemplateResponse | StoryDetailResponse | null;
  } | null>(null);
  const [loadingTemplate, setLoadingTemplate] = useState(false);
  const [readiness, setReadiness] = useState<{
    story: StorySummary;
    detail: StoryDetailResponse | null;
    loading: boolean;
    error: string | null;
  } | null>(null);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 8 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: boardKeyboardCoordinates,
    }),
  );

  const grouped = useMemo(
    () =>
      Object.fromEntries(
        WORKFLOW_STATUSES.map((status) => [
          status,
          stories.filter((story) => story.status === status),
        ]),
      ) as Record<WorkflowStatus, StorySummary[]>,
    [stories],
  );
  const activeStory = stories.find((story) => story.id === activeId) ?? null;
  const visibleBoardColumns = BOARD_COLUMNS.filter((column) =>
    visibleColumns.has(column.id),
  );

  function setColumnVisibility(columnId: BoardColumnId, visible: boolean) {
    setVisibleColumns((current) => {
      const next = new Set(current);
      if (visible) {
        next.add(columnId);
      } else {
        next.delete(columnId);
      }
      return next;
    });
  }

  async function requestStatus(story: StorySummary, status: WorkflowStatus) {
    if (status === story.status || pendingId) {
      return;
    }
    if (status === "ready") {
      setReadiness({ story, detail: null, loading: true, error: null });
      try {
        const response = await fetch(
          `/api/projects/${encodeURIComponent(project.slug)}/stories/${encodeURIComponent(story.id)}`,
        );
        const body = (await response.json()) as
          | StoryDetailResponse
          | { message?: string };
        if (!response.ok) {
          throw new Error(
            "message" in body
              ? body.message
              : "No se pudo comprobar la Definition of Ready.",
          );
        }
        setReadiness({
          story,
          detail: body as StoryDetailResponse,
          loading: false,
          error: null,
        });
      } catch (error) {
        setReadiness({
          story,
          detail: null,
          loading: false,
          error:
            error instanceof Error
              ? error.message
              : "No se pudo comprobar la Definition of Ready.",
        });
      }
      return;
    }
    await commitStatus(story, status);
  }

  async function commitStatus(story: StorySummary, status: WorkflowStatus) {
    const previous = story.status;
    setPendingId(story.id);
    setFeedback(null);
    setStories((current) =>
      current.map((item) =>
        item.id === story.id ? { ...item, status } : item,
      ),
    );
    try {
      const response = await fetch(
        `/api/projects/${encodeURIComponent(project.slug)}/stories/${encodeURIComponent(story.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "status",
            status,
            expectedRevision: revision,
            expectedBlobSha: story.blobSha,
            expectedPath: story.path,
          }),
        },
      );
      const result = (await response.json().catch(() => ({
        ok: false,
        code: "invalid-response",
        message: "El servidor devolvió una respuesta inválida.",
      }))) as WriteResponse;
      if (!result.ok) {
        setStories((current) =>
          current.map((item) =>
            item.id === story.id ? { ...item, status: previous } : item,
          ),
        );
        if (result.code === "conflict" && "remote" in result) {
          setConflict(result);
          router.refresh();
        } else {
          setFeedback({ tone: "error", message: result.message });
        }
        return;
      }
      setRevision(result.revision);
      setStories((current) =>
        current.map((item) =>
          item.id === story.id
            ? { ...item, status, blobSha: result.blobSha }
            : item,
        ),
      );
      setFeedback({
        tone: "success",
        message: `${story.id} pasó a ${STATUS_LABELS[status]}. Commit ${result.commitSha.slice(0, 10)} confirmado.`,
      });
      router.refresh();
    } catch {
      setStories((current) =>
        current.map((item) =>
          item.id === story.id ? { ...item, status: previous } : item,
        ),
      );
      setFeedback({
        tone: "error",
        message: "No se pudo contactar con el servidor.",
      });
    } finally {
      setPendingId(null);
      setReadiness(null);
    }
  }

  function onDragStart(event: DragStartEvent) {
    setActiveId(String(event.active.id));
  }

  function onDragEnd(event: DragEndEvent) {
    setActiveId(null);
    const target = event.over?.id;
    const story = stories.find((item) => item.id === String(event.active.id));
    if (
      story &&
      typeof target === "string" &&
      WORKFLOW_STATUSES.includes(target as WorkflowStatus)
    ) {
      void requestStatus(story, target as WorkflowStatus);
    }
  }

  async function openCreate() {
    setLoadingTemplate(true);
    setFeedback(null);
    try {
      const response = await fetch(
        `/api/projects/${encodeURIComponent(project.slug)}/stories`,
      );
      const body = (await response.json()) as
        | StoryTemplateResponse
        | { message?: string };
      if (!response.ok) {
        throw new Error(
          "message" in body ? body.message : "No se pudo cargar la plantilla.",
        );
      }
      setEditor({ mode: "create", source: body as StoryTemplateResponse });
    } catch (error) {
      setFeedback({
        tone: "error",
        message:
          error instanceof Error
            ? error.message
            : "No se pudo cargar la plantilla.",
      });
    } finally {
      setLoadingTemplate(false);
    }
  }

  function onSaved(response: WriteSuccessResponse, draft: StoryDraft) {
    setRevision(response.revision);
    setFeedback({
      tone: "success",
      message: `${draft.id} guardada. Commit ${response.commitSha.slice(0, 10)} confirmado.`,
    });
    router.refresh();
  }

  return (
    <>
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1">
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Board · {stories.length} stories
            </p>
            <h2 className="text-xl font-semibold tracking-tight">
              Flujo de trabajo
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ColumnVisibilitySheet
              visibleColumns={visibleColumns}
              onVisibilityChange={setColumnVisibility}
            />
            <Button
              type="button"
              onClick={openCreate}
              disabled={loadingTemplate}
            >
              {loadingTemplate ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <PlusIcon data-icon="inline-start" />
              )}
              {loadingTemplate ? "Cargando plantilla…" : "Nueva story"}
            </Button>
          </div>
        </div>

        {feedback ? (
          <Alert variant={feedback.tone === "error" ? "destructive" : "default"}>
            {feedback.tone === "error" ? (
              <AlertCircleIcon />
            ) : (
              <CheckCircle2Icon />
            )}
            <AlertTitle>
              {feedback.tone === "error"
                ? "No se aplicó el cambio"
                : "Cambio confirmado"}
            </AlertTitle>
            <AlertDescription>{feedback.message}</AlertDescription>
          </Alert>
        ) : null}

        <DndContext
          id={`${project.slug}-story-board`}
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragStart={onDragStart}
          onDragCancel={() => setActiveId(null)}
          onDragEnd={onDragEnd}
          accessibility={{
            screenReaderInstructions: {
              draggable:
                "Pulsa espacio o enter para tomar una story, usa las flechas para moverla y vuelve a pulsar para soltarla. Escape cancela.",
            },
          }}
        >
          {visibleBoardColumns.length > 0 ? (
            <div
              data-testid="story-board-scroll"
              className="overflow-x-auto pb-3"
            >
              <div className="grid w-full grid-flow-col auto-cols-[minmax(17rem,1fr)] items-start gap-3">
                {visibleBoardColumns.map((column) => (
                  <BoardColumn
                    key={column.id}
                    definition={column}
                    groupedStories={grouped}
                    project={project.slug}
                    pendingId={pendingId}
                    mutationLocked={Boolean(pendingId)}
                    onStatusChange={requestStatus}
                  />
                ))}
              </div>
            </div>
          ) : (
            <Empty className="min-h-48 border">
              <EmptyHeader>
                <EmptyTitle>No hay columnas visibles</EmptyTitle>
                <EmptyDescription>
                  Abre Columnas y elige al menos una para volver a mostrar el
                  board.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}

          <DragOverlay>
            {activeStory ? (
              <StoryCardPreview story={activeStory} />
            ) : null}
          </DragOverlay>
        </DndContext>
      </div>

      <StoryDetailSheet
        key={selectedStoryId ?? "closed"}
        project={project.slug}
        storyId={selectedStoryId ?? null}
        onClose={() => router.push(`/projects/${encodeURIComponent(project.slug)}`)}
        onEdit={(detail) => setEditor({ mode: "edit", source: detail })}
      />

      {editor ? (
        <StoryEditorDialog
          key={
            editor.mode === "edit" && editor.source && "story" in editor.source
              ? `${editor.source.story.id}-${editor.source.revision}`
              : `create-${editor.source?.revision ?? "loading"}`
          }
          project={project.slug}
          epicOptions={epicOptions}
          source={editor.source}
          mode={editor.mode}
          open
          onOpenChange={(open) => {
            if (!open) {
              setEditor(null);
            }
          }}
          onSaved={onSaved}
          onConflict={(nextConflict) => {
            setConflict(nextConflict);
            router.refresh();
          }}
        />
      ) : null}

      <ReadinessDialog
        state={readiness}
        onClose={() => setReadiness(null)}
        onConfirm={(story) => void commitStatus(story, "ready")}
      />
      <ConflictDialog conflict={conflict} onClose={() => setConflict(null)} />
    </>
  );
}

function BoardColumn({
  definition,
  groupedStories,
  project,
  pendingId,
  mutationLocked,
  onStatusChange,
}: {
  definition: BoardColumnDefinition;
  groupedStories: Record<WorkflowStatus, StorySummary[]>;
  project: string;
  pendingId: string | null;
  mutationLocked: boolean;
  onStatusChange: (story: StorySummary, status: WorkflowStatus) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-xl border bg-muted/35 p-2">
      {definition.statuses.map((status) => (
        <BoardLane
          key={status}
          status={status}
          stories={groupedStories[status]}
          project={project}
          pendingId={pendingId}
          mutationLocked={mutationLocked}
          onStatusChange={onStatusChange}
        />
      ))}
    </div>
  );
}

function BoardLane({
  status,
  stories,
  project,
  pendingId,
  mutationLocked,
  onStatusChange,
}: {
  status: WorkflowStatus;
  stories: StorySummary[];
  project: string;
  pendingId: string | null;
  mutationLocked: boolean;
  onStatusChange: (story: StorySummary, status: WorkflowStatus) => void;
}) {
  const { isOver, setNodeRef } = useDroppable({ id: status });
  return (
    <section
      ref={setNodeRef}
      aria-labelledby={`column-${status}`}
      className={cn(
        "flex min-h-40 min-w-0 flex-col gap-2 rounded-lg bg-background/70 p-2 transition-shadow",
        isOver && "ring-2 ring-ring",
      )}
    >
      <header className="flex items-center justify-between gap-2 px-1 py-0.5">
        <div className="flex min-w-0 items-center gap-2">
          <CircleIcon className="size-3 shrink-0 text-muted-foreground" />
          <h3 id={`column-${status}`} className="truncate text-sm font-medium">
            {STATUS_LABELS[status]}
          </h3>
        </div>
        <Badge variant="secondary">{stories.length}</Badge>
      </header>

      {stories.length > 0 ? (
        <div className="flex flex-col gap-2">
          {stories.map((story) => (
            <StoryCard
              key={story.id}
              story={story}
              project={project}
              pending={pendingId === story.id}
              mutationLocked={mutationLocked}
              onStatusChange={onStatusChange}
            />
          ))}
        </div>
      ) : (
        <Empty className="min-h-28 border">
          <EmptyHeader>
            <EmptyTitle>Sin stories</EmptyTitle>
            <EmptyDescription>
              Suelta aquí una card o usa su selector de estado.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </section>
  );
}

function ColumnVisibilitySheet({
  visibleColumns,
  onVisibilityChange,
}: {
  visibleColumns: Set<BoardColumnId>;
  onVisibilityChange: (columnId: BoardColumnId, visible: boolean) => void;
}) {
  return (
    <Sheet>
      <SheetTrigger
        render={
          <Button type="button" variant="outline">
            <Columns3Icon data-icon="inline-start" />
            Columnas · {visibleColumns.size}/{BOARD_COLUMNS.length}
          </Button>
        }
      />
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Columnas del board</SheetTitle>
          <SheetDescription>
            Elige qué etapas quieres ver. Los estados agrupados se muestran
            siempre juntos.
          </SheetDescription>
        </SheetHeader>
        <FieldSet className="px-4">
          <FieldLegend variant="label">Columnas visibles</FieldLegend>
          <FieldGroup data-slot="checkbox-group">
            {BOARD_COLUMNS.map((column) => {
              const checked = visibleColumns.has(column.id);
              return (
                <Field key={column.id} orientation="horizontal">
                  <Checkbox
                    id={`board-column-${column.id}`}
                    checked={checked}
                    onCheckedChange={(nextChecked) =>
                      onVisibilityChange(column.id, nextChecked)
                    }
                  />
                  <FieldContent>
                    <FieldLabel htmlFor={`board-column-${column.id}`}>
                      <FieldTitle>{column.label}</FieldTitle>
                    </FieldLabel>
                    <FieldDescription>{column.description}</FieldDescription>
                  </FieldContent>
                </Field>
              );
            })}
          </FieldGroup>
        </FieldSet>
      </SheetContent>
    </Sheet>
  );
}

function StoryCard({
  story,
  project,
  pending,
  mutationLocked,
  onStatusChange,
}: {
  story: StorySummary;
  project: string;
  pending: boolean;
  mutationLocked: boolean;
  onStatusChange: (story: StorySummary, status: WorkflowStatus) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    isDragging,
  } = useDraggable({ id: story.id });
  return (
    <Card
      ref={setNodeRef}
      style={
        transform
          ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` }
          : undefined
      }
      className={cn(
        "gap-3 p-3",
        isDragging && "opacity-30",
        story.diagnostics.length > 0 && "border-destructive/40",
      )}
    >
      <CardHeader className="flex-row items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <CardDescription className="font-mono text-[11px]">
            {story.id}
          </CardDescription>
          <CardTitle className="text-sm leading-snug">
            <Link
              href={`/projects/${encodeURIComponent(project)}/stories/${encodeURIComponent(story.id)}`}
              className="outline-none hover:underline focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-ring"
            >
              {story.title}
            </Link>
          </CardTitle>
        </div>
        <Button
          ref={setActivatorNodeRef}
          type="button"
          variant="ghost"
          size="icon-sm"
          className="touch-none"
          aria-label={`Mover ${story.id}`}
          disabled={mutationLocked}
          {...listeners}
          {...attributes}
        >
          {pending ? <Spinner /> : <GripVerticalIcon />}
        </Button>
      </CardHeader>
      <CardContent className="gap-2">
        <div className="flex flex-wrap gap-1.5">
          <Badge variant="outline">
            {story.priority}
          </Badge>
          <Badge variant="secondary">{story.epic}</Badge>
          {story.diagnostics.length > 0 ? (
            <Badge variant="destructive">
              {story.diagnostics.length} errores
            </Badge>
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground">
          Depende de{" "}
          {story.dependsOn.length > 0 ? story.dependsOn.join(", ") : "—"}
        </p>
        <Select
          items={STATUS_ITEMS}
          value={story.status}
          disabled={mutationLocked}
          onValueChange={(value) => {
            if (value) {
              onStatusChange(story, value as WorkflowStatus);
            }
          }}
        >
          <SelectTrigger
            size="sm"
            className="w-full"
            aria-label={`Cambiar estado de ${story.id}`}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false}>
            <SelectGroup>
              {STATUS_ITEMS.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </CardContent>
    </Card>
  );
}

function StoryCardPreview({ story }: { story: StorySummary }) {
  return (
    <Card className="w-72 gap-2 p-3 shadow-xl">
      <CardHeader>
        <CardDescription className="font-mono text-[11px]">
          {story.id}
        </CardDescription>
        <CardTitle className="text-sm">{story.title}</CardTitle>
      </CardHeader>
    </Card>
  );
}

function ReadinessDialog({
  state,
  onClose,
  onConfirm,
}: {
  state: {
    story: StorySummary;
    detail: StoryDetailResponse | null;
    loading: boolean;
    error: string | null;
  } | null;
  onClose: () => void;
  onConfirm: (story: StorySummary) => void;
}) {
  const satisfied =
    state?.detail?.readiness.every((check) => check.satisfied) ?? false;
  return (
    <Dialog open={Boolean(state)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Comprobar Definition of Ready</DialogTitle>
          <DialogDescription>
            Antes de mover {state?.story.id ?? "la story"} a Ready, se valida el
            contenido Markdown confirmado.
          </DialogDescription>
        </DialogHeader>
        {state?.loading ? (
          <div className="flex min-h-32 items-center justify-center">
            <Spinner />
          </div>
        ) : null}
        {state?.error ? (
          <Alert variant="destructive">
            <AlertCircleIcon />
            <AlertTitle>No se pudo validar</AlertTitle>
            <AlertDescription>{state.error}</AlertDescription>
          </Alert>
        ) : null}
        {state?.detail ? (
          <ul className="flex flex-col gap-2">
            {state.detail.readiness.map((check) => (
              <li key={check.id} className="flex items-start gap-2 text-sm">
                {check.satisfied ? (
                  <CheckCircle2Icon className="mt-0.5 size-4 shrink-0" />
                ) : (
                  <CircleIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
                )}
                <span>{check.label}</span>
              </li>
            ))}
          </ul>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={!state || !satisfied}
            onClick={() => state && onConfirm(state.story)}
          >
            Confirmar Ready
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ConflictDialog({
  conflict,
  onClose,
}: {
  conflict: WriteConflictResponse | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={Boolean(conflict)}
      onOpenChange={(open) => !open && onClose()}
    >
      <DialogContent className="max-h-[calc(100dvh-1rem)] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Conflicto: no se creó ningún commit en la rama</DialogTitle>
          <DialogDescription>
            {conflict?.message} Compara ambas versiones y decide manualmente
            después de refrescar.
          </DialogDescription>
        </DialogHeader>
        {conflict ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <VersionPanel
              title="Versión local"
              revision={conflict.local.revision}
              content={conflict.local.content}
            />
            <VersionPanel
              title="Versión remota"
              revision={conflict.remote.revision}
              content={conflict.remote.content}
            />
          </div>
        ) : null}
        <DialogFooter>
          <Button type="button" onClick={onClose}>
            Cerrar y refrescar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function VersionPanel({
  title,
  revision,
  content,
}: {
  title: string;
  revision: string;
  content: string | null;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-2 rounded-lg border p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{title}</h3>
        <Badge variant="outline">{revision.slice(0, 10) || "—"}</Badge>
      </div>
      <pre className="max-h-80 overflow-auto rounded-lg bg-muted p-3 font-mono text-xs whitespace-pre-wrap">
        {content ?? "El archivo no existe en esta versión."}
      </pre>
    </section>
  );
}

const boardKeyboardCoordinates: KeyboardCoordinateGetter = (
  event,
  { currentCoordinates, context },
) => {
  if (
    !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.code)
  ) {
    return currentCoordinates;
  }
  const currentStatus = String(context.over?.id ?? "");
  const sourceRect = context.droppableRects.get(currentStatus);
  if (!sourceRect) {
    return currentCoordinates;
  }

  const sourceCenter = {
    x: sourceRect.left + sourceRect.width / 2,
    y: sourceRect.top + sourceRect.height / 2,
  };
  const isHorizontal =
    event.code === "ArrowLeft" || event.code === "ArrowRight";
  const direction =
    event.code === "ArrowRight" || event.code === "ArrowDown" ? 1 : -1;
  const candidates = BOARD_STATUS_ORDER.flatMap((status) => {
    if (status === currentStatus) {
      return [];
    }
    const rect = context.droppableRects.get(status);
    if (!rect) {
      return [];
    }
    const center = {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
    const primaryDelta = isHorizontal
      ? center.x - sourceCenter.x
      : center.y - sourceCenter.y;
    if (primaryDelta * direction <= 1) {
      return [];
    }
    const secondaryDelta = isHorizontal
      ? Math.abs(center.y - sourceCenter.y)
      : Math.abs(center.x - sourceCenter.x);
    return [
      {
        rect,
        score: Math.abs(primaryDelta) + secondaryDelta * 0.35,
      },
    ];
  });
  const target = candidates.reduce<(typeof candidates)[number] | null>(
    (best, candidate) =>
      !best || candidate.score < best.score ? candidate : best,
    null,
  );
  if (!target) {
    return currentCoordinates;
  }

  return {
    x:
      currentCoordinates.x +
      target.rect.left +
      target.rect.width / 2 -
      sourceCenter.x,
    y:
      currentCoordinates.y +
      target.rect.top +
      Math.min(target.rect.height / 2, 72) -
      (sourceRect.top + Math.min(sourceRect.height / 2, 72)),
  };
};
