"use client";

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", background: "#050505", color: "#fafafa", display: "grid", placeItems: "center", minHeight: "100vh", margin: 0 }}>
        <div style={{ textAlign: "center", maxWidth: 420, padding: 24 }}>
          <h1>Buna hit a problem</h1>
          <p>Please try again. If it keeps happening, the developer has been told.</p>
          <button onClick={reset} style={{ background: "#fafafa", color: "#050505", border: 0, borderRadius: 0, padding: "10px 16px", fontWeight: 500 }}>Try again</button>
        </div>
      </body>
    </html>
  );
}
