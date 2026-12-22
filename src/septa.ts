let n = 0;
export const septa = <T>(path: string, query: Record<string, string> = {}) => new Promise<T>((ok, no) => {
  const name = `septa${++n}`, tag = document.createElement("script"), box = window as unknown as Record<string, unknown>;
  const end = () => { clearTimeout(timer); tag.remove(); box[name] = () => { delete box[name]; }; };
  const timer = setTimeout(() => { end(); no(new Error(`SEPTA ${path} timed out`)); }, 20e3);
  box[name] = (d: T) => { end(); delete box[name]; ok(d); };
  tag.onerror = () => { end(); delete box[name]; no(new Error(`SEPTA ${path} failed`)); };
  tag.src = `https://www3.septa.org/api/${path}/index.php?${new URLSearchParams({ ...query, callback: name })}`; tag.referrerPolicy = "no-referrer";
  document.head.append(tag);
});
