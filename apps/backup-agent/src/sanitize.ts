/**
 * Remove credenciais de texto destinado a logs e respostas: valores de
 * segredos conhecidos, URLs com credenciais, PGPASSWORD e cabeçalhos Bearer.
 */
export function makeSanitizer(secrets: string[]): (text: string) => string {
  const values = secrets.filter((s) => s.length >= 4).sort((a, b) => b.length - a.length);
  return (text: string): string => {
    let out = text;
    for (const v of values) out = out.split(v).join('***');
    out = out.replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi, '$1***:***@');
    out = out.replace(/(PGPASSWORD|PASSWORD|TOKEN|SECRET)=\S+/gi, '$1=***');
    out = out.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/g, 'Bearer ***');
    return out;
  };
}
