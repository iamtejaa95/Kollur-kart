import { createAuthClient } from 'better-auth/client';
import { phoneNumberClient } from 'better-auth/client/plugins';
import { sentinelClient } from '@better-auth/infra/client';
import { getApiBaseUrl } from './api';

export const authClient = createAuthClient({
  baseURL: getApiBaseUrl() || 'https://kollur-kart.onrender.com',
  fetchOptions: {
    credentials: 'omit',
  },
  plugins: [phoneNumberClient(), sentinelClient()],
});
