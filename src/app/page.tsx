import { Button } from "@/components/ui/button";
import { getSqlitePath, pingSqlite } from "@/lib/sqlite";

export const dynamic = "force-dynamic";

export default function Home() {
  const sqlitePath = getSqlitePath();
  const sqlite = pingSqlite();

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-8 px-6 py-16">
      <div className="space-y-3">
        <p className="text-sm font-medium tracking-wide text-muted-foreground uppercase">
          Product OS App
        </p>
        <h1 className="text-3xl font-semibold tracking-tight text-foreground">
          Base operativa lista
        </h1>
        <p className="max-w-prose text-muted-foreground">
          Monolito Next.js con TypeScript, Tailwind, shadcn/ui, SQLite y Docker
          Compose. La conexión a GitHub y el índice del vault llegan en
          historias posteriores.
        </p>
      </div>

      <div className="space-y-2 text-sm text-muted-foreground">
        <p>
          SQLite:{" "}
          <span className="font-medium text-foreground">
            {sqlite.ok ? "disponible" : "error"}
          </span>
        </p>
        <p className="break-all font-mono text-xs">{sqlitePath}</p>
      </div>

      <div>
        <Button type="button">Bootstrap OK</Button>
      </div>
    </main>
  );
}
