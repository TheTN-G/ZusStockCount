import {
  Children,
  Fragment,
  isValidElement,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import { Check, ChevronDown, Search } from "lucide-react";

type OptionProps = {
  value?: string | number;
  disabled?: boolean;
  children?: ReactNode;
};

type SearchOption = {
  value: string;
  label: string;
  disabled: boolean;
};

function getText(node: ReactNode): string {
  return Children.toArray(node)
    .map((child) => {
      if (typeof child === "string" || typeof child === "number") return String(child);
      if (isValidElement<{ children?: ReactNode }>(child)) return getText(child.props.children);
      return "";
    })
    .join("")
    .trim();
}

function getOptions(children: ReactNode): SearchOption[] {
  const options: SearchOption[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement<OptionProps>(child)) return;
    if (child.type === "option") {
      const label = getText(child.props.children);
      options.push({
        value: String(child.props.value ?? label),
        label,
        disabled: Boolean(child.props.disabled),
      });
      return;
    }
    if (child.type === Fragment || child.type === "optgroup") {
      options.push(...getOptions(child.props.children));
    }
  });
  return options;
}

export function SearchableSelect(props: SelectHTMLAttributes<HTMLSelectElement>) {
  const {
    children,
    value,
    defaultValue,
    onChange,
    onInvalid,
    className,
    id,
    disabled = false,
    required,
    "aria-label": ariaLabel,
    ...nativeProps
  } = props;
  const options = useMemo(() => getOptions(children), [children]);
  const [uncontrolledValue, setUncontrolledValue] = useState(
    String(defaultValue ?? ""),
  );
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const currentValue = String(value ?? uncontrolledValue);
  const selected = options.find((option) => option.value === currentValue);
  const filteredOptions = options.filter((option) =>
    option.label.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  );

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    return () => document.removeEventListener("pointerdown", closeOnOutsideClick);
  }, [open]);

  function choose(option: SearchOption) {
    if (option.disabled) return;
    if (value === undefined) setUncontrolledValue(option.value);
    const target = { value: option.value } as HTMLSelectElement;
    onChange?.({
      target,
      currentTarget: target,
    } as ChangeEvent<HTMLSelectElement>);
    setSearch("");
    setOpen(false);
  }

  function handleInvalid(event: FormEvent<HTMLSelectElement>) {
    onInvalid?.(event as FormEvent<HTMLSelectElement>);
    event.preventDefault();
    triggerRef.current?.focus();
    setOpen(true);
  }

  return (
    <div ref={rootRef} className="relative w-full">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            setOpen(true);
          }
          if (event.key === "Escape") setOpen(false);
        }}
        className={`field flex w-full items-center justify-between gap-2 text-left font-normal ${className ?? ""}`}
      >
        <span className={selected ? "truncate" : "truncate text-muted-foreground"}>
          {selected?.label || "Choose an option"}
        </span>
        <ChevronDown size={15} className="shrink-0 text-muted-foreground" />
      </button>

      <select
        {...nativeProps}
        value={currentValue}
        required={required}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-hidden="true"
        tabIndex={-1}
        className="sr-only"
        onChange={onChange}
        onInvalid={handleInvalid}
      >
        {children}
      </select>

      {open && (
        <div className="absolute left-0 top-full z-[80] mt-1 w-full min-w-[14rem] rounded-xl border border-border bg-card p-2 shadow-xl">
          <label className="relative block">
            <Search size={14} className="absolute left-3 top-2.5 text-muted-foreground" />
            <input
              ref={searchRef}
              type="search"
              autoComplete="off"
              aria-label={`Search ${ariaLabel || "options"}`}
              placeholder="Search options…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setOpen(false);
                if (event.key === "Enter" && filteredOptions.length === 1) {
                  event.preventDefault();
                  choose(filteredOptions[0]);
                }
              }}
              className="field h-9 pl-9 text-xs"
            />
          </label>
          <div role="listbox" className="mt-2 max-h-56 overflow-y-auto">
            {filteredOptions.length ? (
              filteredOptions.map((option) => (
                <button
                  key={`${option.value}:${option.label}`}
                  type="button"
                  role="option"
                  aria-selected={option.value === currentValue}
                  disabled={option.disabled}
                  onClick={() => choose(option)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="truncate">{option.label || "—"}</span>
                  {option.value === currentValue && <Check size={14} className="shrink-0 text-primary" />}
                </button>
              ))
            ) : (
              <p className="px-3 py-4 text-center text-xs text-muted-foreground">
                No matching options.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
