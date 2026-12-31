export const dirname = (p: string) => p.slice(0, Math.max(1, p.lastIndexOf("/")));
export const basename = (p: string) => p.slice(p.lastIndexOf("/") + 1);

export function resolve(base: string, rel: string): string {
  const parts = rel.startsWith("/") ? [] : base.split("/").filter(Boolean);
  for (const s of rel.split("/")) {
    if (s === "..") parts.pop();
    else if (s && s !== ".") parts.push(s);
  }
  return "/" + parts.join("/");
}

export function relative(fromDir: string, to: string): string {
  const a = fromDir.split("/").filter(Boolean), b = to.split("/").filter(Boolean);
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  // Rien en commun : le chemin absolu est plus clair qu'une suite de « .. ».
  return i === 0 ? to : [...a.slice(i).map(() => ".."), ...b.slice(i)].join("/");
}

const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
export const isUrl = (s: string) => /^[a-z][a-z\d+.-]+:/i.test(s);

/** Chemin local visé par un lien ou une image ; null pour une adresse web. */
export function localPath(href: string, documentPath: string | null): string | null {
  if (href.startsWith("file://")) return decode(href.slice(7));
  if (isUrl(href) || href.startsWith("//")) return null;
  const clean = decode(href.replace(/[?#].*$/, ""));
  if (clean.startsWith("/")) return resolve("/", clean);
  return documentPath && clean ? resolve(dirname(documentPath), clean) : null;
}
