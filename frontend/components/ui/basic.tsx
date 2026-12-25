"use client";
import { ChevronDown, ChevronRight, Check, X, type LucideIcon } from "lucide-react";
import Link, { type LinkProps } from "next/link";
import { Dialog as RDialog, DropdownMenu as RMenu, Select as RSelect, Switch as RSwitch, Tooltip as RTooltip } from "radix-ui";
import { forwardRef, useId, useState, type ButtonHTMLAttributes, type ReactNode } from "react";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "default" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  icon?: LucideIcon;
};

const button = (variant: NonNullable<ButtonProps["variant"]>, size: NonNullable<ButtonProps["size"]>, className?: string) =>
  cx(
    "inline-flex shrink-0 items-center justify-center rounded-sm whitespace-nowrap transition-colors duration-100 disabled:pointer-events-none disabled:opacity-45",
    size === "sm" ? "h-7 gap-1.5 px-2.5 text-sm" : size === "lg" ? "h-11 gap-2 px-5 text-md" : "h-8 gap-1.5 px-3.5 text-base",
    variant === "primary" && "bg-primary font-medium text-ink hover:bg-primary-2 active:bg-primary",
    variant === "default" && "border border-line-strong bg-surface text-ink hover:bg-surface-3 active:bg-surface",
    variant === "ghost" && "text-ink-2 hover:bg-surface-2 hover:text-ink",
    variant === "danger" && "border border-fail/50 bg-fail/10 text-[#ff9a9f] hover:bg-fail/20",
    className,
  );
const glyph = { sm: 14, md: 15, lg: 18 };

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "default", size = "md", icon: Icon, className, children, type = "button", ...p },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={button(variant, size, className)}
      {...p}
    >
      {Icon && <Icon size={glyph[size]} strokeWidth={1.75} aria-hidden />}
      {children}
    </button>
  );
});

/** A link that looks like a button, for actions that open another page. */
export function LinkButton({ variant = "default", size = "md", icon: Icon, className, children, ...p }: LinkProps & Pick<ButtonProps, "variant" | "size" | "icon"> & { className?: string; children: ReactNode }) {
  return (
    <Link className={button(variant, size, className)} {...p}>
      {Icon && <Icon size={glyph[size]} strokeWidth={1.75} aria-hidden />}
      {children}
    </Link>
  );
}

export function Tip({ label, side = "bottom", children }: { label: ReactNode; side?: "top" | "right" | "bottom" | "left"; children: ReactNode }) {
  return (
    <RTooltip.Root>
      <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
      <RTooltip.Portal>
        <RTooltip.Content
          side={side}
          sideOffset={6}
          collisionPadding={8}
          className="z-60 max-w-64 rounded-sm border border-line-strong bg-surface-2 px-2.5 py-1.5 text-sm text-ink"
        >
          {label}
        </RTooltip.Content>
      </RTooltip.Portal>
    </RTooltip.Root>
  );
}

export const IconButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string; active?: boolean; side?: "top" | "right" | "bottom" | "left"; size?: number }
>(function IconButton({ icon: Icon, label, active, side = "bottom", size = 16, className, ...p }, ref) {
  return (
    <Tip label={label} side={side}>
      <button
        ref={ref}
        type="button"
        aria-label={label}
        aria-pressed={active}
        className={cx(
          "inline-flex size-8 shrink-0 items-center justify-center rounded-sm transition-colors duration-100 disabled:pointer-events-none disabled:opacity-40",
          active ? "bg-surface-3 text-ink" : "text-ink-2 hover:bg-surface-2 hover:text-ink",
          className,
        )}
        {...p}
      >
        <Icon size={size} strokeWidth={1.75} aria-hidden />
      </button>
    </Tip>
  );
});

export interface Option<T extends string> {
  value: T;
  label: string;
  hint?: string;
}

export function Select<T extends string>({
  value, onChange, options, label, disabled, className, placeholder,
}: {
  value: T | undefined;
  onChange: (v: T) => void;
  options: Option<T>[];
  label: string;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
}) {
  // An empty string shows the placeholder; undefined would hand the state over to the component.
  return (
    <RSelect.Root value={value ?? ""} onValueChange={(v) => onChange(v as T)} disabled={disabled}>
      <RSelect.Trigger aria-label={label} className={cx("field flex items-center justify-between gap-2 text-left", className)}>
        <span className="truncate">
          <RSelect.Value placeholder={placeholder} />
        </span>
        <ChevronDown size={13} className="shrink-0 text-ink-3" aria-hidden />
      </RSelect.Trigger>
      <RSelect.Portal>
        <RSelect.Content
          position="popper"
          sideOffset={4}
          collisionPadding={8}
          className="animate-pop z-60 max-h-(--radix-select-content-available-height) min-w-(--radix-select-trigger-width) max-w-80 overflow-hidden rounded-md border border-line-strong bg-surface"
        >
          <RSelect.Viewport className="p-1">
            {options.map((o) => (
              <RSelect.Item
                key={o.value}
                value={o.value}
                className="flex cursor-default items-start gap-2 rounded-sm px-2 py-1.5 outline-none data-highlighted:bg-surface-3"
              >
                <span className="mt-0.5 w-3 shrink-0">
                  <RSelect.ItemIndicator>
                    <Check size={12} aria-hidden />
                  </RSelect.ItemIndicator>
                </span>
                <span>
                  <RSelect.ItemText>{o.label}</RSelect.ItemText>
                  {o.hint && <span className="block text-sm text-ink-3">{o.hint}</span>}
                </span>
              </RSelect.Item>
            ))}
          </RSelect.Viewport>
        </RSelect.Content>
      </RSelect.Portal>
    </RSelect.Root>
  );
}

export function Switch({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-3">
      <label htmlFor={id} className="text-ink-2">
        {label}
        {hint && <span className="block text-sm text-ink-3">{hint}</span>}
      </label>
      <RSwitch.Root
        id={id}
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled}
        className="relative mt-0.5 h-4 w-7 shrink-0 rounded-full border border-line-strong bg-bg-3 transition-colors data-[state=checked]:border-primary-2 data-[state=checked]:bg-primary disabled:opacity-45"
      >
        <RSwitch.Thumb className="block size-2.5 translate-x-0.5 rounded-full bg-ink-2 transition-transform data-[state=checked]:translate-x-3.5 data-[state=checked]:bg-ink" />
      </RSwitch.Root>
    </div>
  );
}

/** Two to four exclusive choices. */
export function Segmented<T extends string>({ value, onChange, options, label, className, disabled }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; hint?: string }[]; label: string; className?: string; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label={label} className={cx("inline-flex rounded-sm border border-line-strong bg-bg-3 p-px", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          title={o.hint}
          aria-checked={value === o.value}
          disabled={disabled}
          onClick={() => onChange(o.value)}
          className={cx(
            "h-7 flex-1 rounded-[4px] px-2.5 whitespace-nowrap transition-colors duration-100 disabled:opacity-45",
            value === o.value ? "bg-surface-3 text-ink" : "text-ink-3 hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Collapsible block inside a pane. */
export function Section({ title, children, defaultOpen = true, aside, id }: { title: string; children: ReactNode; defaultOpen?: boolean; aside?: ReactNode; id?: string }) {
  const [open, setOpen] = useState(defaultOpen);
  const body = useId();
  return (
    <section className="border-b" id={id}>
      <div className="flex h-9 items-center pr-3">
        <h3 className="min-w-0 flex-1">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={body}
            onClick={() => setOpen(!open)}
            className="flex h-9 w-full items-center gap-1.5 pl-2 text-left text-base font-medium text-ink hover:text-ink"
          >
            <ChevronRight size={13} className={cx("shrink-0 text-ink-3 transition-transform duration-150", open && "rotate-90")} aria-hidden />
            <span className="truncate">{title}</span>
          </button>
        </h3>
        {aside}
      </div>
      <div id={body} hidden={!open} className="px-3 pt-0.5 pb-3">
        {children}
      </div>
    </section>
  );
}

export function PaneHeader({ title, children, as: H = "h2" }: { title: ReactNode; children?: ReactNode; as?: "h1" | "h2" }) {
  return (
    <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b pr-1.5 pl-3">
      <H className="truncate text-base font-medium">{title}</H>
      <div className="flex items-center gap-0.5">{children}</div>
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex h-full min-h-32 flex-col items-start justify-center gap-1.5 p-6">
      <p className="text-md font-medium text-ink">{title}</p>
      {children && <p className="max-w-md text-ink-2">{children}</p>}
      {action && <div className="mt-2 flex flex-wrap gap-2">{action}</div>}
    </div>
  );
}

export type Tone = "ok" | "fail" | "limit" | "neutral" | "chaser" | "target" | "estimate";
const TONE: Record<Tone, string> = {
  ok: "bg-ok",
  fail: "bg-fail",
  limit: "bg-limit",
  neutral: "bg-ink-3",
  chaser: "bg-chaser",
  target: "bg-target",
  estimate: "bg-estimate",
};

/** State marker: a coloured square next to words, so colour is never the only signal. */
export function Status({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 whitespace-nowrap", className)}>
      <span aria-hidden className={cx("size-2 shrink-0 rounded-[1px]", TONE[tone])} />
      {children}
    </span>
  );
}

export function Modal({
  open, onClose, title, description, children, wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <RDialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <RDialog.Portal>
        <RDialog.Overlay className="fixed inset-0 z-50 bg-bg/70" />
        <RDialog.Content
          aria-describedby={description ? undefined : ""}
          className={cx(
            "animate-pop fixed inset-x-3 top-[10vh] z-50 mx-auto max-h-[80vh] overflow-auto rounded-md border border-line-strong bg-surface",
            wide ? "max-w-4xl" : "max-w-md",
          )}
        >
          <div className="flex items-start justify-between gap-3 px-4 pt-3.5">
            <div>
              <RDialog.Title className="text-lg font-medium">{title}</RDialog.Title>
              {description && <RDialog.Description className="mt-1 text-ink-2">{description}</RDialog.Description>}
            </div>
            <RDialog.Close asChild>
              <button type="button" aria-label="Close" className="-mr-1 rounded-sm p-1 text-ink-3 hover:bg-surface-3 hover:text-ink">
                <X size={15} aria-hidden />
              </button>
            </RDialog.Close>
          </div>
          <div className="px-4 pt-3 pb-4">{children}</div>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

export function Drawer({ open, onClose, title, side = "left", children }: { open: boolean; onClose: () => void; title: string; side?: "left" | "right"; children: ReactNode }) {
  return (
    <RDialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <RDialog.Portal>
        <RDialog.Overlay className="fixed inset-0 z-50 bg-bg/60" />
        <RDialog.Content
          aria-describedby=""
          style={{ "--from": side === "left" ? "-100%" : "100%" } as React.CSSProperties}
          className={cx(
            "animate-drawer fixed inset-y-0 z-50 flex w-[min(22rem,88vw)] flex-col border-line-strong bg-bg-2",
            side === "left" ? "left-0 border-r" : "right-0 border-l",
          )}
        >
          <div className="flex h-10 shrink-0 items-center justify-between border-b pr-1.5 pl-3">
            <RDialog.Title className="text-base font-medium">{title}</RDialog.Title>
            <RDialog.Close asChild>
              <button type="button" aria-label="Close" className="rounded-sm p-1.5 text-ink-3 hover:bg-surface-3 hover:text-ink">
                <X size={15} aria-hidden />
              </button>
            </RDialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-auto">{children}</div>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

export interface MenuItem {
  label: string;
  icon?: LucideIcon;
  onSelect?: () => void;
  checked?: boolean;
  danger?: boolean;
  disabled?: boolean;
  separator?: boolean;
  hint?: string;
  color?: string;
}

export function Menu({ trigger, items, align = "start", label }: { trigger: ReactNode; items: MenuItem[]; align?: "start" | "end" | "center"; label?: string }) {
  return (
    <RMenu.Root>
      <RMenu.Trigger asChild>{trigger}</RMenu.Trigger>
      <RMenu.Portal>
        <RMenu.Content
          align={align}
          sideOffset={4}
          collisionPadding={8}
          aria-label={label}
          className="animate-pop z-60 max-h-[70vh] min-w-48 overflow-auto rounded-md border border-line-strong bg-surface p-1"
        >
          {items.map((m, i) => {
            if (m.separator) return <RMenu.Separator key={i} className="my-1 h-px bg-line-strong" />;
            const cls = cx(
              "flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 outline-none data-disabled:opacity-40 data-highlighted:bg-surface-3",
              m.danger && "text-[#ff9a9f]",
            );
            if (m.checked !== undefined)
              return (
                <RMenu.CheckboxItem
                  key={m.label}
                  checked={m.checked}
                  disabled={m.disabled}
                  onCheckedChange={() => m.onSelect?.()}
                  onSelect={(e) => e.preventDefault()}
                  className={cls}
                >
                  <span className="flex size-3.5 items-center justify-center rounded-[2px] border border-line-strong">
                    <RMenu.ItemIndicator>
                      <Check size={11} aria-hidden />
                    </RMenu.ItemIndicator>
                  </span>
                  {m.color && <span aria-hidden className="h-0.5 w-3" style={{ background: m.color }} />}
                  {m.label}
                </RMenu.CheckboxItem>
              );
            return (
              <RMenu.Item key={m.label} disabled={m.disabled} onSelect={m.onSelect} className={cls}>
                {m.icon && <m.icon size={14} strokeWidth={1.75} aria-hidden />}
                <span className="flex-1">{m.label}</span>
                {m.hint && <span className="num text-sm text-ink-3">{m.hint}</span>}
              </RMenu.Item>
            );
          })}
        </RMenu.Content>
      </RMenu.Portal>
    </RMenu.Root>
  );
}

export function Confirm({ open, onClose, onConfirm, title, body, action }: { open: boolean; onClose: () => void; onConfirm: () => void; title: string; body: string; action: string }) {
  return (
    <Modal open={open} onClose={onClose} title={title} description={body}>
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="danger"
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          {action}
        </Button>
      </div>
    </Modal>
  );
}
