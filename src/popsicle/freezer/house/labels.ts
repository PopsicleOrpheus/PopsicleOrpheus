/*
 * The names of the things in the house's rooms (their tags on hover), set
 * from the translations before the rooms are drawn (House.tsx): the room
 * drawings are plain SVG strings, outside React.
 */

let labels: Record<string, string> = {};

export function setLabels(next: Record<string, string>) {
  labels = next;
}

export const lbl = (key: string) => labels[key] ?? key;
