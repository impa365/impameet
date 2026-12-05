import 'server-only';
import { config } from '../config';
import { db } from '../db';
import { parseMasterKey } from '../security/secrets';
import type { ProviderDeps } from './providers';

let deps: ProviderDeps | undefined;

/** The platform-wide Google/Azure credentials (secrets decrypted with the server key). */
export function translationProviderDeps(): ProviderDeps {
  if (deps) return deps;
  const cfg = config();
  deps = {
    sql: db(),
    key: cfg.encryptionKey ? parseMasterKey(cfg.encryptionKey) : null,
  };
  return deps;
}
