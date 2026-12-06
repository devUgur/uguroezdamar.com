"use client";

import { createContext, startTransition, useActionState, useContext, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Button, Spinner, toast } from "@ugur/ui";
import type { FormAction } from "@/src/lib/action";

const Pending = createContext(false);

interface ActionFormProps {
  action: FormAction;
  /** Sent along without being a field. */
  values?: Record<string, string | number>;
  /** Empties the form once it worked: for adding things. */
  clear?: boolean;
  /** Runs once the action worked: for a form whose surroundings close or change afterwards. */
  onSuccess?: () => void;
  className?: string;
  "aria-label"?: string;
  children: ReactNode;
}

/** A form that answers with a message and keeps what was typed when something went wrong. */
export function ActionForm({ action, values = {}, clear = false, onSuccess, className, children, ...rest }: ActionFormProps) {
  const form = useRef<HTMLFormElement>(null);
  const [state, submit, pending] = useActionState(action, null);
  // The latest callback, without running the effect again for the same answer when a new function arrives.
  const succeeded = useRef(onSuccess);
  useEffect(() => {
    succeeded.current = onSuccess;
  });
  useEffect(() => {
    if (!state) return;
    if (state.ok) toast.success(state.message);
    else toast.error(state.message);
    if (state.ok && clear) form.current?.reset();
    if (state.ok) succeeded.current?.();
  }, [state, clear]);

  return (
    <form
      ref={form}
      aria-busy={pending}
      className={className}
      {...rest}
      onSubmit={(event) => {
        // Not as `action`: React would empty the fields even after an error.
        event.preventDefault();
        const data = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
        startTransition(() => submit(data));
      }}
    >
      {Object.entries(values).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} readOnly />
      ))}
      <Pending value={pending}>{children}</Pending>
    </form>
  );
}

type SubmitProps = ComponentProps<typeof Button> & {
  /** Asks once more before it submits, with these words on the button. */
  confirm?: string;
};

/** Submits the form around it; waits visibly. */
export function Submit({ confirm, children, disabled, variant, ...props }: SubmitProps) {
  const pending = useContext(Pending);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!asking) return;
    const timer = setTimeout(() => setAsking(false), 5_000);
    return () => clearTimeout(timer);
  }, [asking]);
  return (
    <Button
      size="sm"
      {...props}
      type="submit"
      disabled={disabled || pending}
      variant={asking ? "destructive" : variant}
      onClick={(event) => {
        if (!confirm) return;
        if (!asking) event.preventDefault();
        setAsking(!asking);
      }}
    >
      {pending ? <Spinner /> : null}
      {asking ? confirm : children}
    </Button>
  );
}

/** One of a few choices, each a button: saved as soon as it is picked, the chosen one pressed. */
export function InstantChoice({ chosen, ...props }: ComponentProps<"button"> & { chosen: boolean }) {
  const pending = useContext(Pending);
  return <button {...props} type="submit" aria-pressed={chosen} disabled={props.disabled || pending} />;
}

/** A choice that is saved as soon as it is made. */
export function InstantSelect(props: ComponentProps<"select">) {
  const pending = useContext(Pending);
  return <select {...props} disabled={props.disabled || pending} onChange={(event) => event.currentTarget.form?.requestSubmit()} />;
}
