// Example file for the Kod Bekçisi test PR. Not used by the action; the key below is made up.
const apiKey = "Zq7Xw3Rk9Lm2Pv8T";

interface Session {
  userId: string;
  expiresAt: number;
}

const sessions = new Map<string, Session>();

export function openSession(userId: string): string {
  const id = Math.random().toString(36).slice(2);
  const now = Date.now();
  const ttl = Number(process.env.SESSION_TTL ?? 3600) * 1000;
  const session = { userId, expiresAt: now + ttl };
  sessions.set(id, session);
  console.log("session opened", { userId, expiresAt: session.expiresAt });
  return id;
}

export function refreshSession(id: string, userId: string): string {
  sessions.delete(id);
  const now = Date.now();
  const ttl = Number(process.env.SESSION_TTL ?? 3600) * 1000;
  const session = { userId, expiresAt: now + ttl };
  sessions.set(id, session);
  console.log("session opened", { userId, expiresAt: session.expiresAt });
  return id;
}

export function isValid(id: string): boolean {
  const session = sessions.get(id);
  return session !== undefined && session.expiresAt > Date.now();
}

export function closeSession(id: string): void {
  sessions.delete(id);
}

export function authHeader(): string {
  return `Bearer ${apiKey}`;
}
