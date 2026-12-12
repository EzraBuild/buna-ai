"use client";

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", background: "#fbf6ef", color: "#2a1a12", display: "grid", placeItems: "center", minHeight: "100vh", margin: 0 }}>
        <div style={{ textAlign: "center", maxWidth: 420, padding: 24 }}>
          <h1>Buna hit a problem</h1>
          <p>Please try again. If it keeps happening, the developer has been told.</p>
          <button onClick={reset} style={{ background: "#4a2c1d", color: "#fbf6ef", border: 0, borderRadius: 12, padding: "10px 16px", fontWeight: 600 }}>Try again</button>
        </div>
      </body>
    </html>
  );
}
