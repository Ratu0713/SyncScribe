// frontend/src/pages/VerifyEmail.jsx
import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import AuthLayout, {
  buttonStyle,
  errorStyle,
  infoStyle,
  inputStyle,
  labelStyle,
  linkStyle,
} from '../components/auth/AuthLayout';
import { verifyEmail, resendCode, errorMessage } from '../services/authService';
import { useAuth } from '../context/AuthContext';

export default function VerifyEmail() {
  const navigate = useNavigate();
  const location = useLocation();
  const { signIn } = useAuth();

  const email = location.state?.email;
  const [code, setCode] = useState('');
  const [cooldown, setCooldown] = useState(location.state?.retryAfter ?? 0);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  // Count the resend timer down once per second
  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  // Opened this page directly (no email known)? Start over.
  if (!email) return <Navigate to="/register" replace />;

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setBusy(true);
    try {
      const { token, user } = await verifyEmail(email, code);
      signIn(token, user);
      navigate('/', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setError('');
    setInfo('');
    try {
      const data = await resendCode(email);
      setInfo('A new code is on its way.');
      setCooldown(data.retryAfter ?? 60);
    } catch (err) {
      setError(errorMessage(err));
      const wait = err.response?.data?.retryAfter;
      if (wait) setCooldown(wait);
    }
  };

  return (
    <AuthLayout
      title="Check your email"
      subtitle={`We sent a 6-digit code to ${email}. It expires in 10 minutes.`}
      footer={
        <>
          Wrong address?{' '}
          <Link to="/register" style={linkStyle}>
            Start again
          </Link>
        </>
      }
    >
      {error && <div style={errorStyle}>{error}</div>}
      {info && <div style={infoStyle}>{info}</div>}
      <form onSubmit={submit}>
        <label style={labelStyle}>Verification code</label>
        <input
          style={{ ...inputStyle, fontSize: 22, letterSpacing: 8, textAlign: 'center' }}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="000000"
          maxLength={6}
          required
          autoFocus
        />
        <button
          type="submit"
          disabled={busy || code.length !== 6}
          style={{ ...buttonStyle, opacity: busy || code.length !== 6 ? 0.6 : 1 }}
        >
          {busy ? 'Checking...' : 'Verify'}
        </button>
      </form>

      <button
        type="button"
        onClick={resend}
        disabled={cooldown > 0}
        style={{
          ...buttonStyle,
          marginTop: 10,
          background: 'transparent',
          border: '1px solid var(--bd)',
          color: 'var(--tx)',
          opacity: cooldown > 0 ? 0.5 : 1,
          cursor: cooldown > 0 ? 'default' : 'pointer',
        }}
      >
        {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend code'}
      </button>
    </AuthLayout>
  );
}