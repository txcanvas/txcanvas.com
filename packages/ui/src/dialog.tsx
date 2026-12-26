"use client";

import * as Primitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "./index";

export const Dialog = Primitive.Root;
export const DialogTrigger = Primitive.Trigger;
export const DialogClose = Primitive.Close;

export function DialogContent({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Primitive.Portal>
      <Primitive.Overlay className="fixed inset-0 z-40 bg-black/65 backdrop-blur-sm" />
      <Primitive.Content
        className={cn(
          "fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg -translate-1/2 overflow-y-auto rounded-2xl border border-line bg-card p-6 text-sm shadow-2xl",
          className,
        )}
      >
        <Primitive.Title className="pr-8 text-xl font-semibold tracking-tight">{title}</Primitive.Title>
        <Primitive.Description className="mt-2 mb-5 leading-relaxed text-muted-foreground">
          {description}
        </Primitive.Description>
        {children}
        <Primitive.Close
          aria-label="Close"
          className="absolute top-5 right-5 rounded-md p-1 text-muted-foreground hover:text-white"
        >
          <X size={20} />
        </Primitive.Close>
      </Primitive.Content>
    </Primitive.Portal>
  );
}
