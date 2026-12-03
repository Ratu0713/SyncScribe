// frontend/src/pages/Register.jsx
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AuthLayout, {
  buttonStyle,
  errorStyle,
  inputStyle,
  labelStyle,
  linkStyle,
} from '../components/auth/AuthLayout';
import { register, errorMessage } from '../services/authService';

export default function Register() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');

    if (password.length < 8) return setError('Password must be at least 8 characters.');
    if (password !== confirm) return setError('Passwords do not match.');

    setBusy(true);
    try {
      const data = await register(name.trim(), email.trim(), password);
      navigate('/verify', { state: { email: data.email, retryAfter: data.retryAfter ?? 60 } });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title="Create your account"
      subtitle="We'll email you a 6-digit code to confirm your address."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" style={linkStyle}>
            Log in
          </Link>
        </>
      }
    >
      {error && <div style={errorStyle}>{error}</div>}
      <form onSubmit={submit}>
        <label style={labelStyle}>Name</label>
        <input
          style={inputStyle}
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="name"
          maxLength={50}
          required
          autoFocus
        />
        <label style={labelStyle}>Email</label>
        <input
          style={inputStyle}
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <label style={labelStyle}>Password (at least 8 characters)</label>
        <input
          style={inputStyle}
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        <label style={labelStyle}>Confirm password</label>
        <input
          style={inputStyle}
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          required
        />
        <button type="submit" disabled={busy} style={{ ...buttonStyle, opacity: busy ? 0.6 : 1 }}>
          {busy ? 'Creating account...' : 'Create account'}
        </button>
      </form>
    </AuthLayout>
  );
}