/** The four networks the Social Media page writes for (owner, 2026-12-10). Shared by server and client. */
export const NETS = [
  { k: "instagram", label: "Instagram", color: "linear-gradient(45deg,#f58529,#dd2a7b,#8134af)" },
  { k: "facebook", label: "Facebook", color: "#1877f2" },
  { k: "linkedin", label: "LinkedIn", color: "#0a66c2" },
  { k: "google_business", label: "Google Business", color: "#34a853" },
] as const;
export type Net = (typeof NETS)[number]["k"];

export function Dot({ net }: { net: string }) {
  const n = NETS.find((x) => x.k === net);
  return <span className="inline-block w-2.5 h-2.5 rounded-full shrink-0" style={{ background: n?.color ?? "#999" }} aria-hidden />;
}
