import { Link } from "react-router-dom";

export default function Pending() {
  return (
    <div className="auth">
      <div className="auth-card center">
        <div className="brand big">
          Quran<span>.</span>
        </div>
        <h2>Registration received</h2>
        <p className="muted">
          Your account is waiting for admin approval. Once approved, you can
          sign in.
        </p>
        <Link className="btn" to="/login">
          Back to login
        </Link>
      </div>
    </div>
  );
}
