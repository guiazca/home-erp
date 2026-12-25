/**
 * Remove credenciais de texto destinado a logs e respostas: valores de
 * segredos conhecidos, URLs com credenciais, PGPASSWORD e cabeçalhos Bearer.
 */
export function makeSanitizer(secrets: string[]): (text: string) => string {
  // Every non-empty secret is hidden, however short: a short value that is left in a log is a leak (L6-09).
  const values = secrets.filter((s) => s.length > 0).sort((a, b) => b.length - a.length);
  return (text: string): string => {
    let out = text;
    for (const v of values) out = out.split(v).join('***');
    out = out.replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi, '$1***:***@');
    out = out.replace(/(PGPASSWORD|PASSWORD|TOKEN|SECRET)=\S+/gi, '$1=***');
    // JSON and YAML forms: "password": "x", password: x, token: 'x' (L6-09).
    out = out.replace(/(["']?\b(?:PGPASSWORD|PASSWORD|PASSWD|PWD|TOKEN|SECRET|API_?KEY)\b["']?\s*:\s*)(["']?)[^\s"',}]+\2/gi, '$1$2***$2');
    out = out.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/g, 'Bearer ***');
    return out;
  };
}
