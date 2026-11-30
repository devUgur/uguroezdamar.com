import { Input } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Box, Labeled } from "@/src/ui/parts";
import { addCustomProvider } from "../actions";

/** Any OpenAI-compatible endpoint as a provider of its own. */
export function CustomProviderForm() {
  return (
    <Box>
      <ActionForm action={addCustomProvider} clear className="grid gap-4 @2xl:grid-cols-2" aria-label="Eigener Anbieter">
        <Labeled label="Name">
          <Input name="name" required maxLength={40} placeholder="z. B. Mein vLLM" />
        </Labeled>
        <Labeled label="Basis-URL">
          <Input name="baseUrl" type="url" required placeholder="https://api.example.com/v1" />
        </Labeled>
        <Labeled label="API-Schlüssel" className="@2xl:col-span-2">
          <Input name="apiKey" type="password" autoComplete="off" spellCheck={false} required minLength={8} />
        </Labeled>
        <label className="flex items-center gap-2 text-sm @2xl:col-span-2">
          <input name="private" type="checkbox" className="size-4 accent-primary" />
          Wertet Eingaben nicht aus (dann auch für private Projekte zulässig)
        </label>
        <Submit className="justify-self-start">Anbieter hinzufügen</Submit>
      </ActionForm>
    </Box>
  );
}
