/** Public vocabulary only. This module contains no live orders or puzzle seeds. */
export const ATTRIBUTES = ["shape", "paper", "ribbon", "tag"] as const;
export type Attribute = (typeof ATTRIBUTES)[number];

export const DOMAIN = {
  shape: ["square", "tall", "round", "wide"],
  paper: ["cranberry", "mint", "gold", "ice"],
  ribbon: ["cranberry", "mint", "gold", "ice"],
  tag: ["star", "heart", "tree", "bell"],
} as const;
export const DOMAINS = DOMAIN;

export type Shape = (typeof DOMAIN.shape)[number];
export type Colour = (typeof DOMAIN.paper)[number];
export type Tag = (typeof DOMAIN.tag)[number];
export type AttributeValue = Shape | Colour | Tag;
export type Parcel = { shape: Shape; paper: Colour; ribbon: Colour; tag: Tag };

export const ATTRIBUTE_LABELS: Record<Attribute, string> = {
  shape: "Box shape",
  paper: "Paper",
  ribbon: "Ribbon",
  tag: "Gift tag",
};

export const VALUE_LABELS: Record<AttributeValue, string> = {
  square: "Square", tall: "Tall", round: "Round", wide: "Wide",
  cranberry: "Cranberry", mint: "Mint", gold: "Gold", ice: "Ice",
  star: "Star", heart: "Heart", tree: "Tree", bell: "Bell",
};

export const COLOUR_HEX: Record<Colour, string> = {
  cranberry: "#e8544a",
  mint: "#8ecfa8",
  gold: "#efc660",
  ice: "#a9d8ed",
};

/** A neutral preview, never an answer to a live order. */
export const DEFAULT_PARCEL: Parcel = {
  shape: "square", paper: "cranberry", ribbon: "gold", tag: "star",
};

export const ROUND_NOTES = [
  "For the baker who saves you the last cookie.",
  "For the friend who always brings an extra scarf.",
  "For the neighbour who leaves the porch light on.",
] as const;

export function isAttribute(value: unknown): value is Attribute {
  return typeof value === "string" && (ATTRIBUTES as readonly string[]).includes(value);
}

export function isAttributeValue(attribute: Attribute, value: unknown): value is AttributeValue {
  return typeof value === "string" && (DOMAIN[attribute] as readonly string[]).includes(value);
}

export function isParcel(value: unknown): value is Parcel {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return ATTRIBUTES.every((attribute) => isAttributeValue(attribute, candidate[attribute]));
}
