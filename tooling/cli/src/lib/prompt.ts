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

/** One line of plain text; empty without a terminal or when only Enter was pressed. */
export async function ask(question: string): Promise<string> {
  if (!process.stdin.isTTY) return "";
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(`${question} `, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

/** The answer to a numbered choice: the option's index, or null for an empty or unknown answer. */
export function chosen(answer: string, count: number): number | null {
  const number = Number(answer.trim());
  return Number.isInteger(number) && number >= 1 && number <= count ? number - 1 : null;
}

/** One of several options by its number; Enter alone or anything else means none. Without a terminal: none. */
export async function choose(question: string, options: readonly string[]): Promise<number | null> {
  if (!process.stdin.isTTY) return null;
  options.forEach((option, index) => console.log(`  ${index + 1}  ${option}`));
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(`${question} `, (answer) => {
      rl.close();
      resolve(chosen(answer, options.length));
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
