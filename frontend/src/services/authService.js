// frontend/src/services/authService.js
import http from './http';

export const register = (name, email, password) =>
  http.post('/auth/register', { name, email, password }).then((r) => r.data);

export const verifyEmail = (email, code) =>
  http.post('/auth/verify-email', { email, code }).then((r) => r.data);

export const resendCode = (email) =>
  http.post('/auth/resend-code', { email }).then((r) => r.data);

export const login = (email, password) =>
  http.post('/auth/login', { email, password }).then((r) => r.data);

export const fetchMe = () => http.get('/auth/me').then((r) => r.data.user);

// A readable message for any failed request
export function errorMessage(err) {
  if (err.response?.data?.message) return err.response.data.message;
  if (err.code === 'ECONNABORTED' || err.request) {
    return 'Cannot reach the server. Check your connection and try again.';
  }
  return 'Something went wrong. Please try again.';
}