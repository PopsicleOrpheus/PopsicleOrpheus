import React from "react";

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?:
    | "primary"
    | "primary-soft"
    | "secondary"
    | "outline"
    | "warning"
    | "danger"
    | "danger-ghost"
    | "ghost";
  size?: "sm" | "md" | "lg";
}

export const Button: React.FC<ButtonProps> = ({
  children,
  className = "",
  variant = "primary",
  size = "md",
  ...props
}) => {
  // Popsicle: rounder, the main button with a soft gloss, secondary a
  // light card; colors from the chosen look (theme.css tokens).
  const baseClasses =
    "font-medium rounded-[10px] border focus:outline-none focus-visible:ring-2 focus-visible:ring-logo-primary/40 transition-[background-color,border-color,box-shadow,filter] duration-150 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer";

  const variantClasses = {
    primary:
      "text-white bg-background-ui border-transparent shadow-[inset_0_1px_0_rgba(255,255,255,.22),0_1px_2px_rgba(16,24,40,.18),0_4px_12px_-6px_var(--color-background-ui)] hover:brightness-110 active:brightness-95",
    "primary-soft":
      "text-text bg-logo-primary/12 border-transparent hover:bg-logo-primary/20",
    secondary:
      "text-text bg-surface border-line-strong/45 shadow-[0_1px_2px_rgba(16,24,40,.06)] hover:border-line-strong hover:bg-wash",
    // For screens where secondary's grey fill reads as disabled (onboarding)
    outline:
      "text-text bg-background border-line-strong hover:border-plum focus-visible:ring-1 focus-visible:ring-logo-primary",
    // Secondary's neutral resting look, but hover/focus use the semantic
    // --color-warning token (theme.css) instead of the pink accent — for
    // buttons sitting on warning surfaces like SecureInputWarning
    warning:
      "text-text bg-wash border-line hover:bg-warning-wash hover:border-warning focus:ring-1 focus:ring-warning",
    danger:
      "text-background bg-error border-error hover:bg-error/80 hover:border-error/80 focus:ring-1 focus:ring-error",
    "danger-ghost":
      "text-error border-transparent hover:bg-error-wash focus:bg-error-wash",
    ghost: "text-current border-transparent hover:bg-wash focus:bg-wash",
  };

  const sizeClasses = {
    sm: "px-2 py-1 text-xs",
    md: "px-4 py-[5px] text-sm",
    lg: "px-4 py-2 text-base",
  };

  return (
    <button
      data-ui="button"
      data-variant={variant}
      className={`${baseClasses} ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
};
