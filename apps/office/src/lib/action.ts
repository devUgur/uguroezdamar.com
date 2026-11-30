/** What a form action answers: whether it worked, and one sentence for the person. */
export interface ActionState {
  ok: boolean;
  message: string;
}

export type FormAction = (previous: ActionState | null, form: FormData) => Promise<ActionState>;

export const field = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
};

/** One entry per line. */
export const lines = (form: FormData, name: string): string[] =>
  field(form, name)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

export const PROJECT_ID = /^[a-z0-9-]{1,40}$/;
