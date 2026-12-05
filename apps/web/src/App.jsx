export default function App() {
  return (
    <main className="shell">
      <div className="status-card">
        <p className="eyebrow">MARKETPULSE · FOUNDATION</p>
        <h1>Your workspace is taking shape.</h1>
        <p className="description">
          The local development foundation is ready for the next approved phase.
        </p>
        <p className="status">
          <span aria-hidden="true" /> Frontend is running
        </p>
      </div>
      <footer>Local development · API: {import.meta.env.VITE_API_BASE_URL}</footer>
    </main>
  );
}
