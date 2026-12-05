export const creativeViewPresets = {
  "view-front": { label: "Önden", x: 0, y: 0 },
  "view-side": { label: "Yandan", x: 0, y: -Math.PI / 2 },
  "view-top": { label: "Üstten", x: Math.PI / 2, y: 0 },
} as const;

export type CreativeViewPreset = keyof typeof creativeViewPresets;
