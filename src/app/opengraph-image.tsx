import { ImageResponse } from "next/og";

export const runtime = "edge";

export const alt =
  "Zion, the OpenClaw of you. Personal AI that remembers everything in your browser.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OGImage() {
  return new ImageResponse(
    (
      <div
        style={{
          height: "100%",
          width: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 80px",
          background:
            "linear-gradient(180deg, #EFE7D4 0%, #E6DCC4 100%)",
          color: "#3D352B",
          fontFamily: "Georgia, serif",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
            fontSize: 20,
            letterSpacing: "0.12em",
            textTransform: "uppercase",
            color: "#948672",
            fontFamily: "ui-monospace, monospace",
          }}
        >
          <div
            style={{
              width: 12,
              height: 12,
              borderRadius: 6,
              background: "#7A9B6F",
            }}
          />
          zion . openclaw of chronic care
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <div
            style={{
              fontSize: 96,
              fontStyle: "italic",
              lineHeight: 1.05,
              color: "#3D352B",
            }}
          >
            i remember
          </div>
          <div
            style={{
              fontSize: 96,
              fontStyle: "italic",
              lineHeight: 1.05,
              color: "#5E7E55",
            }}
          >
            everything.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-end",
            fontSize: 20,
            color: "#6B5F50",
            letterSpacing: "0.04em",
            fontFamily: "ui-sans-serif, sans-serif",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div>your personal ai, local-first in the browser</div>
            <div style={{ color: "#948672", fontSize: 16 }}>
              sqlite wasm . chrome built-in ai . anthropic claude
            </div>
          </div>
          <div
            style={{
              fontSize: 16,
              letterSpacing: "0.12em",
              textTransform: "uppercase",
              color: "#948672",
              fontFamily: "ui-monospace, monospace",
            }}
          >
            dialysh-ai.vercel.app
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}
