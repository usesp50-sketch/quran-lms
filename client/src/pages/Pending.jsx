import { Link } from "react-router-dom";
import Icon from "../components/Icon";

export default function Pending() {
  return (
    <div className="auth">
      <div className="auth-card center">
        <div className="auth-brand" style={{ justifyContent: "center" }}>
          <div className="app-logo">
            <Icon name="moon" size={22} strokeWidth={1.6} />
          </div>
          <div className="app-brand-name">
            Quran<span>.</span>
          </div>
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
