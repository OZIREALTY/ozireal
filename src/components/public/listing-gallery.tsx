"use client";

import * as React from "react";
import Image from "next/image";

/**
 * Every uploaded photo of a listing (owner, 2026-12-15): a large picture, arrows, a
 * thumbnail strip, and full screen on click. One of the three client islands §16 allows.
 */
export type GalleryPhoto = { key: string; alt: string | null; kind: "photo" | "floorplan" };

export function ListingGallery({ photos, label }: { photos: GalleryPhoto[]; label: string }) {
  const [i, setI] = React.useState(0);
  const [full, setFull] = React.useState(false);
  const n = photos.length;
  const go = React.useCallback((d: number) => setI((x) => (x + d + n) % n), [n]);

  React.useEffect(() => {
    if (!full) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFull(false);
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [full, go]);

  if (!n) {
    return (
      <div style={{ aspectRatio: "3 / 2", borderRadius: 14, margin: "20px 0", background: "#EEF1F6", display: "grid", placeItems: "center", color: "#6B7280" }}>
        Photos coming soon
      </div>
    );
  }
  const p = photos[i];
  const alt = (q: GalleryPhoto, k: number) => q.alt || `${label}, ${q.kind === "floorplan" ? "floor plan" : `photo ${k + 1}`}`;
  const arrow = (side: "left" | "right"): React.CSSProperties => ({
    position: "absolute",
    top: "50%",
    [side]: 10,
    transform: "translateY(-50%)",
    width: 42,
    height: 42,
    borderRadius: 999,
    border: 0,
    background: "rgba(255,255,255,.92)",
    color: "#0A182E",
    fontSize: 22,
    fontWeight: 800,
    cursor: "pointer",
    boxShadow: "0 2px 10px rgba(0,0,0,.2)",
  });

  return (
    <div style={{ margin: "20px 0" }}>
      <div style={{ position: "relative", aspectRatio: "3 / 2", borderRadius: 14, overflow: "hidden", background: "#EEF1F6" }}>
        <button type="button" onClick={() => setFull(true)} aria-label="Open full screen" style={{ position: "absolute", inset: 0, border: 0, padding: 0, cursor: "zoom-in", background: "transparent" }}>
          <Image
            src={`/media/${p.key}`}
            alt={alt(p, i)}
            fill
            priority={i === 0}
            sizes="(max-width: 1000px) 100vw, 980px"
            style={{ objectFit: p.kind === "floorplan" ? "contain" : "cover", background: p.kind === "floorplan" ? "#fff" : undefined }}
          />
        </button>
        {n > 1 && (
          <>
            <button type="button" aria-label="Previous photo" onClick={() => go(-1)} style={arrow("left")}>‹</button>
            <button type="button" aria-label="Next photo" onClick={() => go(1)} style={arrow("right")}>›</button>
          </>
        )}
        <span style={{ position: "absolute", right: 12, bottom: 12, background: "rgba(10,24,46,.75)", color: "#fff", fontSize: 13, fontWeight: 700, padding: "4px 10px", borderRadius: 999 }}>
          {i + 1} / {n}
        </span>
      </div>

      {n > 1 && (
        <div style={{ display: "flex", gap: 8, overflowX: "auto", marginTop: 10, paddingBottom: 4 }}>
          {photos.map((q, k) => (
            <button
              key={q.key}
              type="button"
              onClick={() => setI(k)}
              aria-label={`Show ${alt(q, k)}`}
              style={{
                position: "relative",
                flex: "0 0 auto",
                width: 96,
                height: 64,
                borderRadius: 8,
                overflow: "hidden",
                padding: 0,
                cursor: "pointer",
                border: k === i ? "3px solid #0034C8" : "3px solid transparent",
                background: "#EEF1F6",
              }}
            >
              <Image src={`/media/${q.key}`} alt="" fill sizes="96px" style={{ objectFit: "cover" }} />
            </button>
          ))}
        </div>
      )}

      {full && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Photos"
          onClick={() => setFull(false)}
          style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(5,10,20,.94)", display: "grid", placeItems: "center" }}
        >
          <div style={{ position: "relative", width: "min(96vw, 1400px)", height: "86vh" }} onClick={(e) => e.stopPropagation()}>
            <Image src={`/media/${p.key}`} alt={alt(p, i)} fill sizes="96vw" style={{ objectFit: "contain" }} />
            {n > 1 && (
              <>
                <button type="button" aria-label="Previous photo" onClick={() => go(-1)} style={arrow("left")}>‹</button>
                <button type="button" aria-label="Next photo" onClick={() => go(1)} style={arrow("right")}>›</button>
              </>
            )}
          </div>
          <button type="button" aria-label="Close" onClick={() => setFull(false)} style={{ position: "fixed", top: 16, right: 16, width: 44, height: 44, borderRadius: 999, border: 0, background: "#fff", fontSize: 22, fontWeight: 800, cursor: "pointer" }}>
            ✕
          </button>
          <span style={{ position: "fixed", bottom: 18, left: "50%", transform: "translateX(-50%)", color: "#fff", fontWeight: 700 }}>
            {i + 1} / {n}
          </span>
        </div>
      )}
    </div>
  );
}
