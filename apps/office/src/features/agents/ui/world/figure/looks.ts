import { hash } from "../../../world/random";

/**
 * How the people of the office look. Colors are names of tokens (`--skin-…`, `--hair-…`, `--cloth-…` in globals.css);
 * "room" is the color of the room somebody works in, so the team can be told apart from far away.
 */
export const SKINS = ["porcelain", "peach", "honey", "amber", "cocoa"] as const;
export const HAIRS = ["black", "brown", "chestnut", "copper", "blond", "silver"] as const;
export const CLOTHS = ["cream", "denim", "navy", "sage", "rose", "mustard", "charcoal", "sand"] as const;

export type Skin = (typeof SKINS)[number];
export type Hair = (typeof HAIRS)[number];
export type Cloth = (typeof CLOTHS)[number] | "room";

export const HAIRSTYLES = ["short", "bob", "bun", "curly", "ponytail", "long", "swept", "beanie"] as const;
export type Hairstyle = (typeof HAIRSTYLES)[number];

export const OUTFITS = ["hoodie", "blazer", "cardigan", "stripes", "shirt", "dungarees"] as const;
export type Outfit = (typeof OUTFITS)[number];

export interface Look {
  skin: Skin;
  hair: Hair;
  style: Hairstyle;
  beard: boolean;
  outfit: Outfit;
  top: Cloth;
  /** Shirt under an open jacket, or the second color of a pattern. */
  inner: Cloth;
  legs: Cloth;
  shoes: Cloth;
  glasses: boolean;
  headphones: boolean;
  scarf: boolean;
}

const PLAIN = { beard: false, glasses: false, headphones: false, scarf: false };

/** The team as the migrations of the API seed it, each with a face of its own. */
const TEAM: Record<string, Look> = {
  chef: { ...PLAIN, skin: "honey", hair: "silver", style: "swept", beard: true, outfit: "blazer", top: "navy", inner: "cream", legs: "charcoal", shoes: "sand", glasses: true },
  "product-owner": { ...PLAIN, skin: "peach", hair: "copper", style: "bob", outfit: "cardigan", top: "room", inner: "cream", legs: "denim", shoes: "rose" },
  "scrum-master": { ...PLAIN, skin: "cocoa", hair: "black", style: "curly", outfit: "stripes", top: "cream", inner: "room", legs: "navy", shoes: "cream", scarf: true },
  "tech-lead": { ...PLAIN, skin: "amber", hair: "black", style: "bun", outfit: "shirt", top: "room", inner: "cream", legs: "charcoal", shoes: "sand", glasses: true },
  developer: { ...PLAIN, skin: "porcelain", hair: "chestnut", style: "short", outfit: "hoodie", top: "room", inner: "cream", legs: "denim", shoes: "cream", headphones: true },
  reviewer: { ...PLAIN, skin: "peach", hair: "blond", style: "ponytail", outfit: "dungarees", top: "cream", inner: "room", legs: "denim", shoes: "mustard" },
  devops: { ...PLAIN, skin: "honey", hair: "brown", style: "beanie", beard: true, outfit: "cardigan", top: "sand", inner: "room", legs: "navy", shoes: "charcoal" },
  designer: { ...PLAIN, skin: "amber", hair: "copper", style: "long", outfit: "shirt", top: "mustard", inner: "room", legs: "charcoal", shoes: "rose", glasses: true },
};

function pick<T>(list: readonly T[], seed: string): T {
  return list[Math.floor(hash(seed) * list.length)] as T;
}

/** Anybody who joins later gets a look drawn from the id: always the same for the same agent. */
export function lookOf(agentId: string): Look {
  // The developer in the cloud is the developer everybody knows; each machine has one of its own.
  const known = TEAM[agentId === "developer@cloud" ? "developer" : agentId];
  if (known) return known;
  const outfit = pick(OUTFITS, `${agentId}:outfit`);
  const style = pick(HAIRSTYLES, `${agentId}:style`);
  return {
    skin: pick(SKINS, `${agentId}:skin`),
    hair: pick(HAIRS, `${agentId}:hair`),
    style,
    beard: ["short", "swept", "beanie"].includes(style) && hash(`${agentId}:beard`) < 0.4,
    outfit,
    top: outfit === "stripes" || outfit === "dungarees" ? "cream" : "room",
    inner: outfit === "stripes" || outfit === "dungarees" ? "room" : "cream",
    legs: pick(["denim", "navy", "charcoal", "sand"] as const, `${agentId}:legs`),
    shoes: pick(["cream", "sand", "rose", "mustard", "charcoal"] as const, `${agentId}:shoes`),
    glasses: hash(`${agentId}:glasses`) < 0.3,
    headphones: hash(`${agentId}:headphones`) < 0.2,
    scarf: hash(`${agentId}:scarf`) < 0.2,
  };
}
