import type { ButtonHTMLAttributes, ReactNode } from "react";

export type ButtonVariant = "primary" | "outline" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Visual treatment. Defaults to `"primary"`. */
  variant?: ButtonVariant;
  /** Control height and padding. Defaults to `"md"`. */
  size?: ButtonSize;
  /** Stretch to fill the width of the parent container. */
  fullWidth?: boolean;
  /** Optional leading icon rendered before the label. */
  leftIcon?: ReactNode;
  /** Optional trailing icon rendered after the label. */
  rightIcon?: ReactNode;
}

const BASE_CLASSES =
  "inline-flex select-none items-center justify-center gap-2 rounded-lg border font-medium " +
  "whitespace-nowrap studio-transition cursor-pointer " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas " +
  "disabled:cursor-not-allowed disabled:opacity-50 disabled:pointer-events-none";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "border-brand bg-brand text-white shadow-sm hover:border-brand-hover hover:bg-brand-hover active:translate-y-px",
  outline:
    "border-line bg-surface text-ink hover:border-brand/40 hover:bg-brand-soft hover:text-brand active:translate-y-px",
  ghost:
    "border-transparent bg-transparent text-ink-muted hover:bg-workspace hover:text-ink",
  danger:
    "border-danger bg-danger text-white shadow-sm hover:border-danger/90 hover:bg-danger/90 active:translate-y-px",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-xs",
  md: "h-10 px-4 text-sm",
  lg: "h-12 px-5 text-base",
};

/**
 * Panda Draft's foundational button. Indigo/Slate by default with semantic
 * variants for secondary, tertiary, and destructive actions.
 */
export default function Button({
  variant = "primary",
  size = "md",
  fullWidth = false,
  leftIcon,
  rightIcon,
  type = "button",
  className = "",
  children,
  ...rest
}: ButtonProps) {
  const classes = [
    BASE_CLASSES,
    VARIANT_CLASSES[variant],
    SIZE_CLASSES[size],
    fullWidth ? "w-full" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button type={type} className={classes} {...rest}>
      {leftIcon ? <span className="shrink-0">{leftIcon}</span> : null}
      {children}
      {rightIcon ? <span className="shrink-0">{rightIcon}</span> : null}
    </button>
  );
}
