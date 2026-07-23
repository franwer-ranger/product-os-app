"use client";

import { useMemo, useState } from "react";
import { AlertCircleIcon, CheckCircle2Icon, CircleIcon } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import {
  getReadinessChecks,
  PRIORITIES,
  STORY_SIZES,
  UNCERTAINTIES,
  WORKFLOW_STATUSES,
  type StoryDraft,
  type StoryPriority,
  type StorySize,
  type StoryUncertainty,
  type WorkflowStatus,
} from "@/lib/vault/story";
import type {
  StoryDetailResponse,
  StoryTemplateResponse,
  WriteConflictResponse,
  WriteResponse,
  WriteSuccessResponse,
} from "@/lib/vault/ui-types";

interface StoryEditorDialogProps {
  project: string;
  epicOptions: Array<{ id: string; title: string }>;
  source: StoryDetailResponse | StoryTemplateResponse | null;
  mode: "create" | "edit";
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (response: WriteSuccessResponse, draft: StoryDraft) => void;
  onConflict: (conflict: WriteConflictResponse) => void;
}

export function StoryEditorDialog({
  project,
  epicOptions,
  source,
  mode,
  open,
  onOpenChange,
  onSaved,
  onConflict,
}: StoryEditorDialogProps) {
  const [draft, setDraft] = useState<StoryDraft | null>(() =>
    source
      ? {
          ...source.fields,
          project,
          body: source.body,
        }
      : null,
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<Array<{ field: string; message: string }>>(
    [],
  );

  const readiness = useMemo(
    () => (draft ? getReadinessChecks(draft) : []),
    [draft],
  );
  const readySatisfied = readiness.every((check) => check.satisfied);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || !source) {
      return;
    }
    setPending(true);
    setError(null);
    setIssues([]);
    try {
      const isEdit = mode === "edit" && "story" in source;
      const url = isEdit
        ? `/api/projects/${encodeURIComponent(project)}/stories/${encodeURIComponent(source.story.id)}`
        : `/api/projects/${encodeURIComponent(project)}/stories`;
      const response = await fetch(url, {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isEdit
            ? {
                mode: "edit",
                expectedRevision: source.revision,
                expectedBlobSha: source.story.blobSha,
                expectedPath: source.story.path,
                draft,
              }
            : {
                expectedRevision: source.revision,
                draft,
              },
        ),
      });
      const result = (await response.json().catch(() => ({
        ok: false,
        code: "invalid-response",
        message: "El servidor devolvió una respuesta inválida.",
      }))) as WriteResponse;
      if (!result.ok) {
        if (result.code === "conflict" && "remote" in result) {
          onConflict(result);
          onOpenChange(false);
          return;
        }
        setError(result.message);
        setIssues("issues" in result && result.issues ? result.issues : []);
        return;
      }
      onSaved(result, draft);
      onOpenChange(false);
    } catch {
      setError("No se pudo contactar con el servidor.");
    } finally {
      setPending(false);
    }
  }

  const fieldError = (field: string) =>
    issues.filter((issue) => issue.field === field);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-1rem)] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {mode === "create" ? "Crear story" : `Editar ${draft?.id ?? "story"}`}
          </DialogTitle>
          <DialogDescription>
            {mode === "create"
              ? "Se usará la plantilla y la convención de nombre del vault conectado."
              : "Solo se reemplazan los campos editables y el cuerpo; el resto del frontmatter se conserva."}
          </DialogDescription>
        </DialogHeader>

        {draft ? (
          <form onSubmit={onSubmit}>
            <FieldGroup>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field data-invalid={fieldError("id").length > 0 || undefined}>
                  <FieldLabel htmlFor="story-id">ID</FieldLabel>
                  <Input
                    id="story-id"
                    value={draft.id}
                    disabled={mode === "edit"}
                    aria-invalid={fieldError("id").length > 0 || undefined}
                    onChange={(event) =>
                      setDraft({ ...draft, id: event.target.value.toUpperCase() })
                    }
                    placeholder="POA-010"
                  />
                  <FieldError errors={fieldError("id")} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="story-project">Proyecto</FieldLabel>
                  <Input id="story-project" value={project} disabled />
                </Field>
              </div>

              <Field data-invalid={fieldError("title").length > 0 || undefined}>
                <FieldLabel htmlFor="story-title">Título</FieldLabel>
                <Input
                  id="story-title"
                  value={draft.title}
                  aria-invalid={fieldError("title").length > 0 || undefined}
                  onChange={(event) =>
                    setDraft({ ...draft, title: event.target.value })
                  }
                />
                <FieldError errors={fieldError("title")} />
              </Field>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <EnumField
                  id="story-status"
                  label="Estado"
                  value={draft.status}
                  values={WORKFLOW_STATUSES}
                  onChange={(value) =>
                    setDraft({ ...draft, status: value as WorkflowStatus })
                  }
                  invalid={fieldError("status").length > 0}
                />
                <EnumField
                  id="story-priority"
                  label="Prioridad"
                  value={draft.priority}
                  values={PRIORITIES}
                  onChange={(value) =>
                    setDraft({ ...draft, priority: value as StoryPriority })
                  }
                  invalid={fieldError("priority").length > 0}
                />
                <EnumField
                  id="story-size"
                  label="Tamaño"
                  value={draft.size || "unset"}
                  values={["unset", ...STORY_SIZES]}
                  onChange={(value) =>
                    setDraft({
                      ...draft,
                      size: value === "unset" ? "" : (value as StorySize),
                    })
                  }
                  invalid={fieldError("size").length > 0}
                />
                <EnumField
                  id="story-uncertainty"
                  label="Incertidumbre"
                  value={draft.uncertainty || "unset"}
                  values={["unset", ...UNCERTAINTIES]}
                  onChange={(value) =>
                    setDraft({
                      ...draft,
                      uncertainty:
                        value === "unset" ? "" : (value as StoryUncertainty),
                    })
                  }
                  invalid={fieldError("uncertainty").length > 0}
                />
              </div>

              <Field data-invalid={fieldError("epic").length > 0 || undefined}>
                <FieldLabel htmlFor="story-epic">Epic</FieldLabel>
                <Select
                  items={epicOptions.map((epic) => ({
                    label: `${epic.id} · ${epic.title}`,
                    value: epic.id,
                  }))}
                  value={draft.epic}
                  onValueChange={(value) =>
                    setDraft({ ...draft, epic: value ?? "" })
                  }
                >
                  <SelectTrigger
                    id="story-epic"
                    className="w-full"
                    aria-invalid={fieldError("epic").length > 0 || undefined}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent alignItemWithTrigger={false}>
                    <SelectGroup>
                      {epicOptions.map((epic) => (
                        <SelectItem key={epic.id} value={epic.id}>
                          {epic.id} · {epic.title}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
                <FieldError errors={fieldError("epic")} />
              </Field>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <ListField
                  id="story-depends"
                  label="Dependencias"
                  value={draft.depends_on}
                  onChange={(depends_on) => setDraft({ ...draft, depends_on })}
                  errors={fieldError("depends_on")}
                />
                <ListField
                  id="story-blocks"
                  label="Bloquea"
                  value={draft.blocks}
                  onChange={(blocks) => setDraft({ ...draft, blocks })}
                  errors={fieldError("blocks")}
                />
                <ListField
                  id="story-labels"
                  label="Labels"
                  value={draft.labels}
                  onChange={(labels) => setDraft({ ...draft, labels })}
                  errors={fieldError("labels")}
                />
              </div>

              <Field>
                <FieldLabel htmlFor="story-body">
                  Cuerpo Markdown completo
                </FieldLabel>
                <Textarea
                  id="story-body"
                  value={draft.body}
                  onChange={(event) =>
                    setDraft({ ...draft, body: event.target.value })
                  }
                  className="min-h-80 font-mono"
                  spellCheck={false}
                />
              </Field>

              {draft.status === "ready" ? (
                <Alert variant={readySatisfied ? "default" : "destructive"}>
                  {readySatisfied ? <CheckCircle2Icon /> : <AlertCircleIcon />}
                  <AlertTitle>Definition of Ready</AlertTitle>
                  <AlertDescription>
                    <ul className="mt-2 flex flex-col gap-1.5">
                      {readiness.map((check) => (
                        <li key={check.id} className="flex items-start gap-2">
                          {check.satisfied ? (
                            <CheckCircle2Icon className="mt-0.5 size-4 shrink-0" />
                          ) : (
                            <CircleIcon className="mt-0.5 size-4 shrink-0" />
                          )}
                          <span>{check.label}</span>
                        </li>
                      ))}
                    </ul>
                  </AlertDescription>
                </Alert>
              ) : null}

              {error ? (
                <Alert variant="destructive">
                  <AlertCircleIcon />
                  <AlertTitle>No se pudo guardar</AlertTitle>
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              ) : null}
            </FieldGroup>

            <DialogFooter className="mt-5">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={
                  pending ||
                  !draft.id.trim() ||
                  !draft.title.trim() ||
                  !draft.epic.trim() ||
                  (draft.status === "ready" && !readySatisfied)
                }
              >
                {pending ? <Spinner data-icon="inline-start" /> : null}
                {pending
                  ? "Guardando…"
                  : mode === "create"
                    ? "Crear y confirmar commit"
                    : "Guardar y confirmar commit"}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <div className="flex min-h-40 items-center justify-center">
            <Spinner />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function EnumField({
  id,
  label,
  value,
  values,
  onChange,
  invalid,
}: {
  id: string;
  label: string;
  value: string;
  values: readonly string[];
  onChange: (value: string) => void;
  invalid: boolean;
}) {
  const items = values.map((item) => ({
    value: item,
    label: item === "unset" ? "Sin definir" : item,
  }));
  return (
    <Field data-invalid={invalid || undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select
        items={items}
        value={value}
        onValueChange={(next) => onChange(next ?? "")}
      >
        <SelectTrigger id={id} className="w-full" aria-invalid={invalid || undefined}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>
          <SelectGroup>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  );
}

function ListField({
  id,
  label,
  value,
  onChange,
  errors,
}: {
  id: string;
  label: string;
  value: string[];
  onChange: (value: string[]) => void;
  errors: Array<{ message: string }>;
}) {
  return (
    <Field data-invalid={errors.length > 0 || undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        value={value.join(", ")}
        aria-invalid={errors.length > 0 || undefined}
        onChange={(event) =>
          onChange(
            event.target.value
              .split(",")
              .map((item) => item.trim())
              .filter(Boolean),
          )
        }
        placeholder="ID-001, ID-002"
      />
      <FieldDescription>IDs o valores separados por comas.</FieldDescription>
      <FieldError errors={errors} />
    </Field>
  );
}
