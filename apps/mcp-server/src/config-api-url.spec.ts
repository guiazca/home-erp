import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';

describe('HOME_ERP_API_URL: o token não viaja em claro para outra máquina', () => {
  it.each(['http://api.exemplo.pt/api/v1', 'http://192.168.1.20:3000/api/v1'])('recusa %s (http fora de loopback)', (url) => {
    expect(() => loadConfig({ HOME_ERP_API_URL: url })).toThrow(/HOME_ERP_API_URL/);
  });

  it.each(['https://api.exemplo.pt/api/v1', 'http://127.0.0.1:3000/api/v1', 'http://localhost:3000/api/v1'])('aceita %s', (url) => {
    expect(loadConfig({ HOME_ERP_API_URL: url }).apiUrl).toBe(url);
  });
});
