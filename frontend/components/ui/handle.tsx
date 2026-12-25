"use client";
import { Separator } from "react-resizable-panels";

/** Line between two panes that can be dragged. */
export const Handle = ({ vertical }: { vertical?: boolean }) => (
  <Separator
    className={
      vertical
        ? "relative h-px bg-line outline-none after:absolute after:inset-x-0 after:-top-1 after:h-2 hover:bg-chaser focus-visible:bg-chaser data-[separator=active]:bg-chaser"
        : "relative w-px bg-line outline-none after:absolute after:inset-y-0 after:-left-1 after:w-2 hover:bg-chaser focus-visible:bg-chaser data-[separator=active]:bg-chaser"
    }
  />
);
