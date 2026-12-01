export function diagnosticPath(input: string): string {
  const path = input.split(/[?#]/, 1)[0];
  if (/\/(?:public|p)\//.test(path)) return "/public/[redacted]";
  return path.replace(/\b[0-9a-f]{8}-[0-9a-f-]{27,}\b/gi, ":id").replace(/\/\d+(?=\/|$)/g, "/:n").slice(0, 256);
}

