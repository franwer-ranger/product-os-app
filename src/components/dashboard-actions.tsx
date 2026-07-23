"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";

export function DashboardActions({ canRefresh }: { canRefresh: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState<"refresh" | "logout" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onRefresh() {
    setError(null);
    setPending("refresh");
    try {
      const response = await fetch("/api/github/refresh", { method: "POST" });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
        refreshStatus?: { state: string; message?: string };
      };
      if (!response.ok) {
        setError(body.error ?? "No se pudo refrescar el índice.");
      } else if (body.refreshStatus?.state === "error") {
        setError(body.refreshStatus.message ?? "El refresh terminó con errores.");
      }
      router.refresh();
    } catch {
      setError("No se pudo contactar con el servidor.");
    } finally {
      setPending(null);
    }
  }

  async function onLogout() {
    setPending("logout");
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.replace("/login");
      router.refresh();
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {canRefresh ? (
          <Button type="button" onClick={onRefresh} disabled={pending !== null}>
            {pending === "refresh" ? "Refrescando…" : "Refrescar índice"}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="outline"
          onClick={onLogout}
          disabled={pending !== null}
        >
          Cerrar sesión
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
