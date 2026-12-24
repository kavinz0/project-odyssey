import katex from "katex";
import "katex/dist/katex.min.css";
import { cx } from "./basic";

/** Typeset equation. The source always comes from this repository or the engine, never from user input. */
export function Tex({ children, block, className, label }: { children: string; block?: boolean; className?: string; label?: string }) {
  const html = katex.renderToString(children, { displayMode: !!block, throwOnError: false, output: "htmlAndMathml" });
  const T = block ? "div" : "span";
  return <T className={cx(block && "my-2 overflow-x-auto overflow-y-hidden py-0.5", className)} aria-label={label} dangerouslySetInnerHTML={{ __html: html }} />;
}
