// frontend/src/pages/Login.jsx
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import AuthLayout, {
  buttonStyle,
  errorStyle,
  inputStyle,
  labelStyle,
  linkStyle,
} from '../components/auth/AuthLayout';
import { login, errorMessage } from '../services/authService';
import { useAuth } from '../context/AuthContext';

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const { signIn } = useAuth();
  const from = location.state?.from || '/';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const { token, user } = await login(email.trim(), password);
      signIn(token, user);
      navigate(from, { replace: true });
    } catch (err) {
      const data = err.response?.data;
      if (err.response?.status === 403 && data?.code === 'EMAIL_NOT_VERIFIED') {
        navigate('/verify', { state: { email: data.email || email.trim(), retryAfter: data.retryAfter ?? 0 } });
        return;
      }
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title="Log in to SyncScribe"
      footer={
        <>
          New here?{' '}
          <Link to="/register" style={linkStyle}>
            Create an account
          </Link>
        </>
      }
    >
      {error && <div style={errorStyle}>{error}</div>}
      <form onSubmit={submit}>
        <label style={labelStyle}>Email</label>
        <input
          style={inputStyle}
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          autoFocus
        />
        <label style={labelStyle}>Password</label>
        <input
          style={inputStyle}
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        <button type="submit" disabled={busy} style={{ ...buttonStyle, opacity: busy ? 0.6 : 1 }}>
          {busy ? 'Logging in...' : 'Log in'}
        </button>
      </form>
    </AuthLayout>
  );
}