/** Where somebody was before the settings opened, so closing them leads back there. Lives as long as the page does. */
let place = "/";

export function rememberPlace(next: string): void {
  place = next;
}

export function lastPlace(): string {
  return place;
}
