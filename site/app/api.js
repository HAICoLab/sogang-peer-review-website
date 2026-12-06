// Talks to the course's Supabase project. Everything goes through two checked RPCs;
// the browser holds only the publishable key and never reads a table directly.
// On localhost with the dev server running, a local stand-in is used instead.

async function devApi(config) {
  const key = `pr-dev-${config.prefix}`;
  const post = async (path, body) => {
    const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error);
    return json;
  };
  const rpc = (fn, args) => post('/__dev/rpc', { fn, args, token: JSON.parse(localStorage.getItem(key) ?? 'null')?.token });
  // Opening the page with ?recovery shows the new-password screen, to try it without mail.
  let recovery = new URLSearchParams(location.search).has('recovery');
  return {
    dev: true,
    recovery: () => recovery,
    linkExpired: false,
    resetPassword: async () => {},
    setPassword: async () => { recovery = false; },
    devUsers: () => fetch('/__dev/users').then((r) => r.json()),
    user: async () => JSON.parse(localStorage.getItem(key) ?? 'null')?.email ?? null,
    signIn: async (email) => localStorage.setItem(key, JSON.stringify(await post('/__dev/login', { email }))),
    signOut: async () => localStorage.removeItem(key),
    read: () => rpc(config.readRpc, {}),
    action: (action, payload) => rpc(config.actionRpc, { action, payload }),
  };
}

export async function createApi(config) {
  if (new URLSearchParams(location.search).has('demo')) return (await import('./demo.js')).demoApi(config);
  if (['localhost', '127.0.0.1'].includes(location.hostname)) {
    const dev = await fetch('/__dev/ping').then((r) => r.ok, () => false);
    if (dev) return devApi(config);
  }
  // A password reset link returns here with its token in the address. Note it before the
  // Supabase client reads and clears it, and keep it for this tab so a reload cannot skip the step.
  const recoveryKey = `pr-recovery-${config.prefix}`;
  const arrived = location.hash;
  const linkExpired = /error_code=otp_expired|error=access_denied/.test(arrived);
  if (/type=recovery/.test(arrived)) sessionStorage.setItem(recoveryKey, '1');
  const { createClient } = await import('./vendor/supabase.js');
  const sb = createClient(config.supabaseUrl, config.supabaseKey, { auth: { storageKey: config.authStorageKey } });
  sb.auth.onAuthStateChange((event) => { if (event === 'PASSWORD_RECOVERY') sessionStorage.setItem(recoveryKey, '1'); });
  const session = (await sb.auth.getSession()).data.session; // waits until the link has been read
  if (!session) sessionStorage.removeItem(recoveryKey);
  if (/access_token=|error=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
  const rpc = async (fn, args) => {
    const { data, error } = await sb.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data;
  };
  return {
    dev: false,
    recovery: () => sessionStorage.getItem(recoveryKey) === '1',
    linkExpired,
    resetPassword: async (email) => {
      const { error } = await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: location.origin + location.pathname });
      if (error) throw new Error(error.status === 429 ? 'pr:wait' : `reset failed: ${error.message}`);
    },
    setPassword: async (password) => {
      const { error } = await sb.auth.updateUser({ password });
      if (error) throw new Error(error.code === 'same_password' ? 'pr:same_password' : error.code === 'weak_password' ? 'pr:weak_password' : `password failed: ${error.message}`);
      sessionStorage.removeItem(recoveryKey);
    },
    user: async () => (await sb.auth.getSession()).data.session?.user?.email ?? null,
    signIn: async (email, password) => {
      const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
      // Only a refused email or password is reported as such; a busy or unreachable server is not.
      if (error) throw new Error(error.code === 'invalid_credentials' || error.status === 400 ? 'pr:signin' : `signin failed: ${error.message}`);
    },
    signOut: async () => { sessionStorage.removeItem(recoveryKey); await sb.auth.signOut(); },
    read: () => rpc(config.readRpc),
    action: (action, payload) => rpc(config.actionRpc, { action, payload }),
  };
}
