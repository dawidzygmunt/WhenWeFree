"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";

export default function EventError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Event page error:", error);
  }, [error]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-4 text-center">
      <h1 className="text-xl font-bold">Coś poszło nie tak</h1>
      <p className="text-muted-foreground">
        Nie udało się wyświetlić wydarzenia. Zapisane terminy są bezpieczne.
      </p>
      <Button onClick={reset}>Spróbuj ponownie</Button>
    </div>
  );
}
