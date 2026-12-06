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
  return {
    dev: true,
    devUsers: () => fetch('/__dev/users').then((r) => r.json()),
    user: async () => JSON.parse(localStorage.getItem(key) ?? 'null')?.email ?? null,
    signIn: async (email) => localStorage.setItem(key, JSON.stringify(await post('/__dev/login', { email }))),
    signOut: async () => localStorage.removeItem(key),
    read: () => rpc(config.readRpc, {}),
    action: (action, payload) => rpc(config.actionRpc, { action, payload }),
  };
}

export async function createApi(config) {
  if (['localhost', '127.0.0.1'].includes(location.hostname)) {
    const dev = await fetch('/__dev/ping').then((r) => r.ok, () => false);
    if (dev) return devApi(config);
  }
  const { createClient } = await import('./vendor/supabase.js');
  const sb = createClient(config.supabaseUrl, config.supabaseKey, { auth: { storageKey: config.authStorageKey } });
  const rpc = async (fn, args) => {
    const { data, error } = await sb.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data;
  };
  return {
    dev: false,
    user: async () => (await sb.auth.getSession()).data.session?.user?.email ?? null,
    signIn: async (email, password) => {
      const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
      // Only a refused email or password is reported as such; a busy or unreachable server is not.
      if (error) throw new Error(error.code === 'invalid_credentials' || error.status === 400 ? 'pr:signin' : `signin failed: ${error.message}`);
    },
    signOut: () => sb.auth.signOut(),
    read: () => rpc(config.readRpc),
    action: (action, payload) => rpc(config.actionRpc, { action, payload }),
  };
}
