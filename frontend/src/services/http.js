// frontend/src/services/http.js
import axios from 'axios';
import { getToken, handleUnauthorized } from './authStore';

// timeout so the sidebar never hangs when the server is unreachable
const http = axios.create({ baseURL: '/api', timeout: 8000 });

// Send the login token with every request
http.interceptors.request.use((config) => {
  const token = getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// A 401 means the saved login is no longer valid
http.interceptors.response.use(
  (res) => res,
  (error) => {
    const url = error.config?.url || '';
    const isAuthForm = url.startsWith('/auth/') && !url.startsWith('/auth/me');
    if (error.response?.status === 401 && !isAuthForm) handleUnauthorized();
    return Promise.reject(error);
  }
);

export default http;