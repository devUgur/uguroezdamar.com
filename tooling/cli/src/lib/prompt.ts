import { createInterface } from "node:readline";

/** A yes/no question in the terminal; "j", "ja", "y" and "yes" mean yes. Without a terminal the answer is no. */
export async function confirm(question: string): Promise<boolean> {
  if (!process.stdin.isTTY) return false;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(`${question} [j/N] `, (answer) => {
      rl.close();
      resolve(/^(j|ja|y|yes)$/i.test(answer.trim()));
    });
  });
}

/**
 * Asks for a value without echoing it. Needs an interactive terminal — a value must be typed
 * by a person, never passed as an argument or piped from a file.
 */
export async function askHidden(question: string): Promise<string | null> {
  if (!process.stdin.isTTY) return null;
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  const output = rl as unknown as { _writeToOutput: (text: string) => void };
  let muted = false;
  output._writeToOutput = (text) => {
    if (!muted) process.stdout.write(text);
  };
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer.trim());
    });
    muted = true;
  });
}
