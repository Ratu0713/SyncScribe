// frontend/src/components/auth/AuthLayout.jsx
import ThemeToggle from "../common/ThemeToggle";

// Kept so Login, Register and VerifyEmail keep working. All colors come from theme.css.
export const labelStyle = {
  display: "block",
  fontSize: 12,
  fontWeight: 500,
  color: "var(--mu)",
};

export const inputStyle = {
  width: "100%",
  padding: "9px 11px",
  margin: "5px 0 14px",
  background: "var(--input-bg)",
  color: "var(--tx)",
  border: "1px solid var(--bd)",
  borderRadius: "var(--r)",
  fontSize: 14,
  fontFamily: "inherit",
};

export const buttonStyle = {
  width: "100%",
  height: 40,
  background: "var(--ac)",
  color: "var(--onac)",
  border: "1px solid var(--ac)",
  borderRadius: "var(--r)",
  fontSize: 14,
  fontWeight: 600,
  cursor: "pointer",
};

export const errorStyle = {
  background: "var(--err-bg)",
  color: "var(--err-tx)",
  padding: "8px 12px",
  borderRadius: "var(--r)",
  fontSize: 13,
  margin: "0 0 14px",
  whiteSpace: "pre-line",
};

export const infoStyle = {
  ...errorStyle,
  background: "var(--info-bg)",
  color: "var(--info-tx)",
};

export const linkStyle = {
  color: "var(--act)",
  textDecoration: "none",
  fontWeight: 500,
};

export default function AuthLayout({ title, subtitle, children, footer }) {
  return (
    <div className="ss-auth">
      <div className="ss-auth-top">
        <span className="ss-brand">
          <span className="ss-logo">S</span>SyncScribe
        </span>
        <ThemeToggle />
      </div>

      <div className="ss-auth-card">
        <h1>{title}</h1>
        {subtitle ? (
          <p className="ss-muted">{subtitle}</p>
        ) : (
          <div className="ss-spacer" />
        )}
        {children}
        {footer && <div className="ss-auth-foot">{footer}</div>}
      </div>
    </div>
  );
}
