"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface ValidateResponse {
  owner: string;
  repo: string;
  defaultBranch: string;
  branches: string[];
}

export default function SetupPage() {
  const router = useRouter();
  const [owner, setOwner] = useState("");
  const [repo, setRepo] = useState("");
  const [token, setToken] = useState("");
  const [branches, setBranches] = useState<string[] | null>(null);
  const [branch, setBranch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onValidate(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      const response = await fetch("/api/github/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ owner: owner.trim(), repo: repo.trim(), token }),
      });
      const body = (await response.json().catch(() => ({}))) as
        | ValidateResponse
        | { error?: string };
      if (!response.ok) {
        setError((body as { error?: string }).error ?? "No se pudo validar el acceso.");
        return;
      }
      const data = body as ValidateResponse;
      setBranches(data.branches);
      setBranch(data.defaultBranch);
    } catch {
      setError("No se pudo contactar con el servidor.");
    } finally {
      setPending(false);
    }
  }

  async function onConnect(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      const response = await fetch("/api/github/connection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner: owner.trim(),
          repo: repo.trim(),
          branch,
          token,
        }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        setError(body.error ?? "No se pudo guardar la conexión.");
        return;
      }
      router.replace("/");
      router.refresh();
    } catch {
      setError("No se pudo contactar con el servidor.");
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center gap-6 px-6 py-12">
      <Card>
        <CardHeader>
          <CardTitle>Conectar un vault de GitHub</CardTitle>
          <CardDescription>
            Usa un fine-grained PAT con permiso{" "}
            <code>Contents: read and write</code>. El token se cifra en reposo y
            nunca se muestra de vuelta.
          </CardDescription>
        </CardHeader>

        {branches === null ? (
          <form onSubmit={onValidate} className="flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Label htmlFor="owner">Owner</Label>
                <Input
                  id="owner"
                  value={owner}
                  onChange={(e) => setOwner(e.target.value)}
                  placeholder="mi-usuario"
                  autoFocus
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="repo">Repositorio</Label>
                <Input
                  id="repo"
                  value={repo}
                  onChange={(e) => setRepo(e.target.value)}
                  placeholder="product-os"
                />
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="token">Fine-grained PAT</Label>
              <Input
                id="token"
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                autoComplete="off"
                placeholder="github_pat_…"
              />
            </div>
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
            <Button
              type="submit"
              size="lg"
              disabled={pending || !owner || !repo || !token}
            >
              {pending ? "Validando…" : "Validar acceso"}
            </Button>
          </form>
        ) : (
          <form onSubmit={onConnect} className="flex flex-col gap-4">
            <CardContent className="gap-2">
              <p className="text-sm text-muted-foreground">
                Acceso confirmado a{" "}
                <span className="font-medium text-foreground">
                  {owner}/{repo}
                </span>
                . Elige la rama a indexar.
              </p>
            </CardContent>
            <div className="flex flex-col gap-2">
              <Label htmlFor="branch">Rama</Label>
              <select
                id="branch"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
              >
                {branches.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setBranches(null);
                  setError(null);
                }}
              >
                Atrás
              </Button>
              <Button type="submit" size="lg" disabled={pending || !branch} className="flex-1">
                {pending ? "Conectando…" : "Conectar e indexar"}
              </Button>
            </div>
          </form>
        )}
      </Card>
    </main>
  );
}
