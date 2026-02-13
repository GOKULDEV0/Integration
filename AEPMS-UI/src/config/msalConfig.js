const clientId = import.meta.env.VITE_AZURE_CLIENT_ID;
const tenantId = import.meta.env.VITE_AZURE_TENANT_ID;
const redirectUri = import.meta.env.VITE_AZURE_REDIRECT_URI || window.location.origin;

export const msalConfig = {
  auth: {
    clientId: clientId,
    authority: `https://login.microsoftonline.com/${tenantId}`,
    redirectUri: redirectUri,
  },
  cache: {
    cacheLocation: 'sessionStorage',
    storeAuthStateInCookie: false,
  },
};

// ✅ UPDATED - Added prompt to always show account picker
export const loginRequest = {
  scopes: ['openid', 'profile', 'email'],
  prompt: 'select_account', // ✅ This forces account selection every time
};

export const silentRequest = {
  scopes: ['openid', 'profile', 'email'],
};