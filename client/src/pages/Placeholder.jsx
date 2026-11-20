export default function Placeholder({ title, phase, points }) {
  return (
    <div className="card">
      <span className="badge">{phase}</span>
      <h2>{title}</h2>
      <p className="muted">This module is coming in a later phase. Plan:</p>
      <ul>
        {points.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    </div>
  );
}
