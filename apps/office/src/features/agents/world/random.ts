/** A number in [0, 1) for a text (FNV-1a): the same in every browser, so all of them plan alike. */
export function hash(text: string): number {
  let result = 2166136261;
  for (let index = 0; index < text.length; index += 1) result = Math.imul(result ^ text.charCodeAt(index), 16777619);
  // A last avalanche: neighbouring seeds ("a:1", "a:2") must not give neighbouring numbers.
  result ^= result >>> 16;
  result = Math.imul(result, 2246822507);
  result ^= result >>> 13;
  return (result >>> 0) / 0x1_0000_0000;
}
