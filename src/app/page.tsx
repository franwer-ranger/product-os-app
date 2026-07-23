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

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-6 py-10">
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
          <CardTitle>Artefactos indexados</CardTitle>
          <CardDescription>Descubiertos en la revisión actual.</CardDescription>
        </CardHeader>
        <CardContent className="gap-1.5">
          {counts.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No se indexó ningún documento.
            </p>
          ) : (
            counts.map(([type, count]) => (
              <div
                key={type}
                className="flex items-center justify-between text-sm"
              >
                <span className="text-muted-foreground">{type}</span>
                <span className="font-medium tabular-nums">{count}</span>
              </div>
            ))
          )}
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
