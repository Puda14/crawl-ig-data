import * as React from "react";
import { cn } from "@/lib/utils";

export function Input({ className, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      data-slot="input"
      className={cn("h-10 w-full min-w-0 rounded-lg border border-border bg-background px-3 text-sm shadow-xs placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-primary/20 disabled:opacity-55", className)}
      {...props}
    />
  );
}
