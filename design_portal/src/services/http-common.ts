import { store } from '@/components/3dmodel/store';
import { setBackendDown } from '@/components/3dmodel/store/backendStatusSlice';
import { CustomToast } from '@/components/3dmodel/utils/CustomToast';
import { getTokenDetail } from '@/components/helper/helper';
import axios, { InternalAxiosRequestConfig } from 'axios';
import Cookies from 'js-cookie';
import React from 'react';
import { toast } from 'react-toastify';

const API_BASE_URL = `${process.env.NEXT_PUBLIC_PUBLIC_API}/${process.env.NEXT_PUBLIC_APP_VERSION}/`;

/** Saved at login; used to get a new access token when the old one expires. */
export const REFRESH_TOKEN_KEY = 'refresh_token';

// Public auth calls answer 401/400 themselves and must never trigger a token refresh.
const AUTH_URLS = ['user/login', 'user/register', 'user/otp', 'user/token', 'user/forgot'];
const isAuthUrl = (url = '') => AUTH_URLS.some((part) => url.replace(/^\//, '').startsWith(part));

let refreshInFlight: Promise<string | null> | null = null;

/** Exchange the saved refresh token for a new access token (one request at a time). */
const refreshAccessToken = (): Promise<string | null> => {
  if (typeof window === 'undefined') return Promise.resolve(null);
  const refresh = localStorage.getItem(REFRESH_TOKEN_KEY);
  if (!refresh) return Promise.resolve(null);

  if (!refreshInFlight) {
    refreshInFlight = axios
      .post(`${API_BASE_URL}user/token/refresh/`, { refresh })
      .then((res) => {
        const access: string | undefined = res.data?.access;
        if (!access) return null;
        Cookies.set('token', access);
        localStorage.setItem('token', access);
        return access;
      })
      .catch(() => null)
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
};

const http = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  },
});

// Dynamically set the token for every request
http.interceptors.request.use(
  (config) => {
    const token = getTokenDetail();
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    const ghostOrgId = typeof window !== 'undefined' ? localStorage.getItem('ghost_org_id') : null;
    if (ghostOrgId && config.headers) {
      config.headers['X-Organization-Id'] = ghostOrgId;
    }
    if (config.data instanceof FormData && config.headers) {
      config.headers['Content-Type'] = 'multipart/form-data';
    }
    return config;
  },
  (error) => Promise.reject(error)
);

http.interceptors.response.use(
  (response) => {
    // If we get a successful response, we can assume the backend is up
    // (Optional: reset backend status if it was down)
    const state = store.getState();
    if (state.backendStatus.isDown) {
      store.dispatch(setBackendDown(false));
    }
    return response;
  },
  async (error) => {
    // Access token expired: refresh it once and replay the request.
    const original = error.config as (InternalAxiosRequestConfig & { _retried?: boolean }) | undefined;
    if (
      error.response?.status === 401 &&
      original &&
      !original._retried &&
      !isAuthUrl(original.url)
    ) {
      original._retried = true;
      const access = await refreshAccessToken();
      if (access) {
        original.headers.Authorization = `Bearer ${access}`;
        return http(original);
      }
    }

    const isNetworkError =
      !error.response || error.code === 'ERR_NETWORK' || error.code === 'ECONNABORTED';
    const isServerError = error.response && [502, 503, 504].includes(error.response.status);

    if (isNetworkError || isServerError) {
      store.dispatch(setBackendDown(true));
    }

    const message = error?.response?.data?.error || error?.response?.data?.detail;
    if (
      typeof window !== 'undefined' &&
      (message === 'You have read-only access as a ghost user.' ||
        message === 'You do not have permission to perform this action.')
    ) {
      toast(React.createElement(CustomToast, { appearance: 'error', message }), {
        position: 'top-right',
        toastId: 'ghost-readonly-access',
        containerId: 'global',
        className:
          '!overflow-hidden !rounded-[0.75rem] !border !border-[var(--primary-color)] !bg-white !p-0',
        style: { padding: 0, minHeight: 'auto' },
      });
    }
    return Promise.reject(error);
  }
);

export default http;
