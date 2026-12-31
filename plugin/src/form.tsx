import type { ReactNode } from "react";
import { cx } from "./parts.tsx";

/** One part of a form, with a number that shows the order. */
export const Section = ({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: ReactNode;
  children: ReactNode;
}) => (
  <fieldset className="my-8 min-w-0">
    <legend className="mb-1 font-bold text-lg">{title}</legend>
    {hint && <p className="mt-0 mb-3 text-muted">{hint}</p>}
    {children}
  </fieldset>
);

interface ChoiceProps {
  type: "radio" | "checkbox";
  name: string;
  checked: boolean;
  onChange: () => void;
  title: ReactNode;
  children?: ReactNode;
  disabled?: boolean;
}

/** A box that can be chosen as a whole. */
export const Choice = ({ type, name, checked, onChange, title, children, disabled = false }: ChoiceProps) => (
  <label
    className={cx(
      "flex min-w-0 items-start gap-3 rounded-box border p-3",
      disabled ? "opacity-60" : "cursor-pointer hover:bg-raised",
      checked && "border-accent bg-raised",
    )}
  >
    <input
      type={type}
      name={name}
      checked={checked}
      onChange={onChange}
      disabled={disabled}
      className="mt-1 shrink-0 accent-accent"
    />
    <span className="grid min-w-0 flex-1 gap-1">
      <span className="font-semibold wrap-anywhere">{title}</span>
      {children && <span className="text-muted text-sm wrap-anywhere">{children}</span>}
    </span>
  </label>
);

/** A few options in one row. Exactly one is chosen. */
export function Segments<T extends string | number>({
  name,
  label,
  value,
  options,
  onChange,
}: {
  name: string;
  label: string;
  value: T;
  options: readonly (readonly [value: T, text: string])[];
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex max-w-full flex-wrap rounded-control border p-0.5"
    >
      {options.map(([option, text]) => (
        <label
          key={option}
          className={cx(
            "cursor-pointer rounded-control px-3 py-1 has-focus-visible:outline-2",
            option === value ? "bg-primary text-on-primary" : "hover:bg-raised",
          )}
        >
          <input
            type="radio"
            name={name}
            className="sr-only"
            checked={option === value}
            onChange={() => onChange(option)}
          />
          {text}
        </label>
      ))}
    </div>
  );
}

/** The end of a form, always in view. */
export const Submit = ({ summary, children }: { summary: ReactNode; children: ReactNode }) => (
  <div className="sticky bottom-0 -mx-2 mt-8 flex flex-wrap items-center justify-between gap-3 border-t bg-background px-2 py-4">
    <div className="min-w-0 text-muted">{summary}</div>
    <div className="flex flex-wrap items-center gap-2">{children}</div>
  </div>
);
